import io
import math
import re
from datetime import date, datetime
from typing import Any
from uuid import UUID

import pandas as pd
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.excel import ExcelDataset, ExcelRow

CURRENCY_RE = re.compile(r"^[₹$€£]?\s*([-+]?\d[\d,]*(?:\.\d+)?)\s*(Cr|L|K|M|B)?%?$", re.IGNORECASE)
MULTIPLIERS = {
    "k": 1_000.0,
    "l": 100_000.0,
    "m": 1_000_000.0,
    "cr": 10_000_000.0,
    "b": 1_000_000_000.0,
}


def _clean_float(val: float | None) -> float | None:
    if val is None or not math.isfinite(val):
        return None
    return val


def _sanitize_value(val: Any) -> Any:
    if isinstance(val, float):
        return _clean_float(val)
    return val


def _sanitize_records(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: _sanitize_value(v) for k, v in row.items()} for row in records]


def parse_numeric_cell(value: Any) -> float | None:
    """Parse plain numbers, percentages, and Indian/Western currency abbreviations (e.g. ₹4.5L)."""
    if value is None or (isinstance(value, float) and not math.isfinite(value)):
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return _clean_float(float(value))
    text = str(value).strip()
    if not text:
        return None
    match = CURRENCY_RE.match(text)
    if not match:
        return None
    num = float(match.group(1).replace(",", ""))
    suffix = (match.group(2) or "").lower()
    return _clean_float(num * MULTIPLIERS.get(suffix, 1.0))


def _normalize_column_name(col: Any, idx: int) -> str:
    raw = str(col).strip() if col is not None and not pd.isna(col) else f"column_{idx + 1}"
    cleaned = re.sub(r"\s+", "_", raw)
    return cleaned or f"column_{idx + 1}"


def _try_parse_date(val: Any) -> date | None:
    if val is None or (isinstance(val, float) and not math.isfinite(val)):
        return None
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    try:
        parsed = pd.to_datetime(str(val), errors="raise")
        return parsed.date()
    except (ValueError, TypeError, OverflowError):
        return None


def _serialize_cell(val: Any) -> Any:
    if val is None or (isinstance(val, float) and not math.isfinite(val)):
        return None
    if isinstance(val, (datetime, date, pd.Timestamp)):
        return val.isoformat()[:10]
    if isinstance(val, (int, float, bool)):
        return _sanitize_value(val)
    return str(val).strip()


async def ingest_spreadsheet(
    db: AsyncSession,
    workspace_id: UUID,
    uploaded_by: UUID | None,
    filename: str,
    content: bytes,
    dataset_name: str,
    category: str = "custom",
    sheet_name: str | None = None,
) -> ExcelDataset:
    """Parse CSV/XLSX bytes, enforce upload limits, detect duplicate columns, and store clean rows."""
    max_bytes = get_settings().MAX_EXCEL_UPLOAD_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise ValueError(f"Uploaded file exceeds maximum size of {get_settings().MAX_EXCEL_UPLOAD_MB} MB")

    lower = filename.lower()
    buffer = io.BytesIO(content)

    if lower.endswith(".csv"):
        df = pd.read_csv(buffer)
        resolved_sheet = "CSV"
    elif lower.endswith((".xlsx", ".xls")):
        xl = pd.ExcelFile(buffer)
        resolved_sheet = sheet_name if sheet_name and sheet_name in xl.sheet_names else xl.sheet_names[0]
        df = xl.parse(resolved_sheet)
    else:
        raise ValueError("Unsupported file format. Upload .xlsx, .xls, or .csv.")

    df = df.dropna(how="all").dropna(axis=1, how="all")
    if df.empty:
        raise ValueError("Uploaded spreadsheet contains no data rows.")

    normalized_cols: list[str] = []
    seen_cols: set[str] = set()
    for idx, raw_col in enumerate(df.columns):
        # pandas appends .1/.2 on duplicate CSV/Excel header strings during parsing
        base_raw = re.sub(r"\.\d+$", "", str(raw_col).strip()) if isinstance(raw_col, str) else raw_col
        col_name = _normalize_column_name(base_raw, idx)
        if col_name.lower() in seen_cols:
            raise ValueError(f"Duplicate column name detected: '{col_name}'")
        seen_cols.add(col_name.lower())
        normalized_cols.append(col_name)

    df.columns = normalized_cols

    columns_schema: list[dict] = []
    numeric_cols: list[str] = []
    date_col: str | None = None

    for col in df.columns:
        series = df[col].dropna()
        parsed_nums = [parse_numeric_cell(v) for v in series]
        num_ratio = sum(1 for v in parsed_nums if v is not None) / max(len(series), 1)

        if len(series) > 0 and num_ratio >= 0.8:
            dtype = "number"
            numeric_cols.append(col)
        else:
            parsed_dates = [_try_parse_date(v) for v in series.head(10)]
            date_ratio = sum(1 for v in parsed_dates if v is not None) / max(min(len(series), 10), 1)
            if len(series) > 0 and date_ratio >= 0.8 and (
                "date" in col.lower() or "month" in col.lower() or "period" in col.lower()
            ):
                dtype = "date"
                if date_col is None:
                    date_col = col
            else:
                dtype = "text"

        columns_schema.append({"name": col, "dtype": dtype})

    records: list[dict] = []
    summary_totals: dict[str, float] = {col: 0.0 for col in numeric_cols}

    for _, row in df.iterrows():
        row_dict: dict[str, Any] = {}
        for col in df.columns:
            raw_val = row[col]
            if col in numeric_cols:
                num_val = parse_numeric_cell(raw_val)
                row_dict[col] = num_val
                if num_val is not None:
                    summary_totals[col] += num_val
            else:
                row_dict[col] = _serialize_cell(raw_val)
        records.append(row_dict)

    summary_stats = {
        "row_count": len(records),
        "numeric_sums": {k: _clean_float(round(v, 2)) for k, v in summary_totals.items()},
    }

    dataset = ExcelDataset(
        workspace_id=workspace_id,
        uploaded_by=uploaded_by,
        name=dataset_name,
        source_filename=filename,
        category=category,
        sheet_name=resolved_sheet,
        row_count=len(records),
        columns_schema=columns_schema,
        summary_stats=summary_stats,
    )
    db.add(dataset)
    await db.flush()

    for idx, rec in enumerate(records):
        period_val = _try_parse_date(rec.get(date_col)) if date_col else None
        db.add(
            ExcelRow(
                dataset_id=dataset.id,
                workspace_id=workspace_id,
                row_index=idx,
                period_date=period_val,
                data=rec,
            )
        )

    await db.commit()
    await db.refresh(dataset)
    return dataset


async def query_dataset(
    db: AsyncSession,
    workspace_id: UUID,
    dataset_id: UUID,
    group_by: str | None = None,
    metric_column: str | None = None,
    aggregation: str = "sum",
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = 50,
) -> dict:
    """Run deterministic pandas aggregation over an uploaded ExcelDataset with optional date filtering."""
    dataset = (
        await db.execute(
            select(ExcelDataset).where(
                ExcelDataset.id == dataset_id,
                ExcelDataset.workspace_id == workspace_id,
            )
        )
    ).scalar_one_or_none()
    if dataset is None:
        raise ValueError("Dataset not found")

    stmt = (
        select(ExcelRow.data)
        .where(ExcelRow.dataset_id == dataset_id, ExcelRow.workspace_id == workspace_id)
        .order_by(ExcelRow.row_index.asc())
    )
    if start_date is not None:
        stmt = stmt.where(ExcelRow.period_date.is_not(None), ExcelRow.period_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(ExcelRow.period_date.is_not(None), ExcelRow.period_date <= end_date)

    rows = (await db.execute(stmt)).scalars().all()
    df = pd.DataFrame(rows)
    if df.empty:
        return {"dataset": dataset.name, "rows": []}

    if not group_by and not metric_column:
        clean_rows = _sanitize_records(df.head(limit).where(pd.notna(df.head(limit)), None).to_dict(orient="records"))
        return {
            "dataset": dataset.name,
            "columns": dataset.columns_schema,
            "summary": dataset.summary_stats,
            "rows": clean_rows,
        }

    if group_by and group_by not in df.columns:
        raise ValueError(f"Unknown group_by column: {group_by}")
    if metric_column and metric_column not in df.columns:
        raise ValueError(f"Unknown metric_column: {metric_column}")

    if group_by and metric_column:
        df[metric_column] = pd.to_numeric(df[metric_column], errors="coerce")
        df = df.dropna(subset=[group_by])
        grouped_obj = df.groupby(group_by)[metric_column]
        if aggregation == "sum":
            grouped = grouped_obj.sum(min_count=1).reset_index()
        else:
            grouped = getattr(grouped_obj, aggregation)().reset_index()
        grouped = grouped.sort_values(by=metric_column, ascending=False, na_position="last").head(limit)
        return {
            "dataset": dataset.name,
            "group_by": group_by,
            "metric_column": metric_column,
            "aggregation": aggregation,
            "rows": _sanitize_records(grouped.to_dict(orient="records")),
        }

    if metric_column:
        series = pd.to_numeric(df[metric_column], errors="coerce").dropna()
        val = _clean_float(round(float(getattr(series, aggregation)()), 2)) if not series.empty else None
        return {
            "dataset": dataset.name,
            "metric_column": metric_column,
            "aggregation": aggregation,
            "value": val,
        }

    counts = df[group_by].value_counts(dropna=True).head(limit).reset_index()
    counts.columns = [group_by, "count"]
    return {
        "dataset": dataset.name,
        "group_by": group_by,
        "rows": _sanitize_records(counts.to_dict(orient="records")),
    }
