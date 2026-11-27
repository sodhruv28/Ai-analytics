from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.analytics import AccountStatus, PlatformType, SyncStatus


class ConnectAccountRequest(BaseModel):
    platform: PlatformType
    external_account_id: str = Field(min_length=1, max_length=200)
    display_name: str = Field(min_length=1, max_length=200)
    access_token: str = Field(default="")
    refresh_token: str = Field(default="")
    token_expires_at: datetime | None = None
    account_metadata: dict = Field(default_factory=dict)


class ConnectedAccountResponse(BaseModel):
    id: UUID
    workspace_id: UUID
    platform: PlatformType
    external_account_id: str
    display_name: str
    status: AccountStatus
    last_synced_at: datetime | None
    sync_error: str | None
    account_metadata: dict


class SyncJobResponse(BaseModel):
    id: UUID
    account_id: UUID | None
    status: SyncStatus
    started_at: datetime | None
    finished_at: datetime | None
    records_synced: int
    error_message: str | None


class SocialPostResponse(BaseModel):
    id: UUID
    platform: PlatformType
    external_post_id: str
    published_at: datetime
    media_type: str
    caption: str
    hashtags: list[str]
    permalink: str | None
    likes: int | None
    comments: int | None
    shares: int | None
    reposts: int | None
    saves: int | None
    views: int | None
    video_views: int | None
    watch_time_seconds: int | None
    reach: int | None
    impressions: int | None
    engagement_rate: float | None
    viral_score: float | None
    metrics_updated_at: datetime | None
    ai_topic: str | None
    ai_format_style: str | None
    ai_sentiment: str | None
    ai_summary: str | None


class OverviewKPIResponse(BaseModel):
    start_date: date
    end_date: date
    total_followers: int | None
    total_views: int | None
    total_reach: int | None
    total_impressions: int | None
    total_engagements: int | None
    avg_engagement_rate: float | None
    total_posts: int
    website_sessions: int | None
    website_users: int | None
    website_page_views: int | None
    best_platform: str | None
    platform_breakdown: list[dict]


class PeriodComparisonResponse(BaseModel):
    metric: str
    platform: str | None = None
    current_start: date
    current_end: date
    previous_start: date
    previous_end: date
    current_value: float | None
    previous_value: float | None
    delta_absolute: float | None
    delta_percent: float | None
