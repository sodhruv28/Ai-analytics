from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_admin
from app.core.config import get_settings
from app.db.session import get_db
from app.models.excel import ExcelDataset, ExcelRow
from app.schemas.excel_chat import ExcelDatasetResponse, ExcelQueryRequest, ExcelRowResponse
from app.services import excel_service

router = APIRouter(prefix="/excel", tags=["Excel Hub"])


@router.post("/upload", response_model=ExcelDatasetResponse, status_code=status.HTTP_201_CREATED)
async def upload_spreadsheet(
    file: UploadFile = File(...),
    name: str = Form(...),
    category: str = Form(default="custom"),
    sheet_name: str | None = Form(default=None),
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    max_bytes = get_settings().MAX_EXCEL_UPLOAD_MB * 1024 * 1024
    if file.size is not None and file.size > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Uploaded file exceeds maximum size of {get_settings().MAX_EXCEL_UPLOAD_MB} MB",
        )
    content = await file.read()
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Uploaded file exceeds maximum size of {get_settings().MAX_EXCEL_UPLOAD_MB} MB",
        )
    try:
        dataset = await excel_service.ingest_spreadsheet(
            db=db,
            workspace_id=ctx.workspace.id,
            uploaded_by=ctx.user.id,
            filename=file.filename or "upload.xlsx",
            content=content,
            dataset_name=name.strip(),
            category=category.strip() or "custom",
            sheet_name=sheet_name,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return ExcelDatasetResponse(
        id=dataset.id,
        workspace_id=dataset.workspace_id,
        name=dataset.name,
        source_filename=dataset.source_filename,
        category=dataset.category,
        sheet_name=dataset.sheet_name,
        row_count=dataset.row_count,
        columns_schema=dataset.columns_schema,
        summary_stats=dataset.summary_stats,
        created_at=dataset.created_at,
    )


@router.get("/datasets", response_model=list[ExcelDatasetResponse])
async def list_datasets(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(ExcelDataset)
            .where(ExcelDataset.workspace_id == ctx.workspace.id)
            .order_by(ExcelDataset.created_at.desc())
        )
    ).scalars().all()
    return [
        ExcelDatasetResponse(
            id=d.id,
            workspace_id=d.workspace_id,
            name=d.name,
            source_filename=d.source_filename,
            category=d.category,
            sheet_name=d.sheet_name,
            row_count=d.row_count,
            columns_schema=d.columns_schema,
            summary_stats=d.summary_stats,
            created_at=d.created_at,
        )
        for d in rows
    ]


@router.get("/datasets/{dataset_id}/rows", response_model=list[ExcelRowResponse])
async def get_dataset_rows(
    dataset_id: UUID,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(ExcelRow)
            .where(ExcelRow.dataset_id == dataset_id, ExcelRow.workspace_id == ctx.workspace.id)
            .order_by(ExcelRow.row_index.asc())
            .offset(offset)
            .limit(limit)
        )
    ).scalars().all()
    return [
        ExcelRowResponse(id=r.id, row_index=r.row_index, period_date=r.period_date, data=r.data)
        for r in rows
    ]


@router.post("/datasets/{dataset_id}/query")
async def query_dataset(
    dataset_id: UUID,
    payload: ExcelQueryRequest,
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await excel_service.query_dataset(
            db,
            ctx.workspace.id,
            dataset_id=dataset_id,
            group_by=payload.group_by,
            metric_column=payload.metric_column,
            aggregation=payload.aggregation,
            start_date=payload.start_date,
            end_date=payload.end_date,
            limit=payload.limit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/datasets/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_dataset(
    dataset_id: UUID,
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    dataset = (
        await db.execute(
            select(ExcelDataset).where(
                ExcelDataset.id == dataset_id,
                ExcelDataset.workspace_id == ctx.workspace.id,
            )
        )
    ).scalar_one_or_none()
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found")
    await db.delete(dataset)
    await db.commit()
