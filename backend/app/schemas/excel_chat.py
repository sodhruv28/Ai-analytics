from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, Field


class ExcelDatasetResponse(BaseModel):
    id: UUID
    workspace_id: UUID
    name: str
    source_filename: str
    category: str
    sheet_name: str
    row_count: int
    columns_schema: list[dict]
    summary_stats: dict
    created_at: datetime


class ExcelRowResponse(BaseModel):
    id: UUID
    row_index: int
    period_date: date | None
    data: dict


class ExcelQueryRequest(BaseModel):
    group_by: str | None = None
    metric_column: str | None = None
    aggregation: str = Field(default="sum", pattern="^(sum|avg|min|max|count)$")
    start_date: date | None = None
    end_date: date | None = None
    limit: int = Field(default=50, ge=1, le=500)


class ChatAskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    session_id: UUID | None = None


class ChatMessageResponse(BaseModel):
    id: UUID
    role: str
    content: str
    tool_calls: list[dict]
    chart_spec: dict | None
    created_at: datetime


class ChatAskResponse(BaseModel):
    session_id: UUID
    answer: str
    tool_calls: list[dict]
    chart_spec: dict | None = None
