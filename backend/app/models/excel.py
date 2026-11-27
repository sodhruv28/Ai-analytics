from datetime import date
from uuid import UUID

from sqlalchemy import Date, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, JSONBCompat, UUIDTimestampMixin


class ExcelDataset(UUIDTimestampMixin, Base):
    """Uploaded spreadsheet dataset (company KPIs, LinkedIn CSV exports, finance, etc.)."""

    __tablename__ = "excel_datasets"

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    uploaded_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    source_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(80), default="custom", nullable=False, index=True)
    sheet_name: Mapped[str] = mapped_column(String(120), default="Sheet1", nullable=False)
    row_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    columns_schema: Mapped[list] = mapped_column(JSONBCompat, default=list, nullable=False)
    summary_stats: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)

    rows: Mapped[list["ExcelRow"]] = relationship(
        back_populates="dataset", cascade="all, delete-orphan"
    )


class ExcelRow(UUIDTimestampMixin, Base):
    """Normalized row from an uploaded spreadsheet stored as JSONB for flexible querying."""

    __tablename__ = "excel_rows"

    dataset_id: Mapped[UUID] = mapped_column(
        ForeignKey("excel_datasets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    period_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    data: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)

    dataset: Mapped["ExcelDataset"] = relationship(back_populates="rows")
