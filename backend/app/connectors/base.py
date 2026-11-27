from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date, datetime

from app.models.analytics import PlatformType


@dataclass(slots=True)
class CanonicalSnapshot:
    platform: PlatformType
    snapshot_date: date
    followers_count: int | None = None
    followers_gained: int | None = None
    reach: int | None = None
    impressions: int | None = None
    views: int | None = None
    engagements: int | None = None
    page_views: int | None = None
    page_visitors: int | None = None
    raw_metrics: dict = field(default_factory=dict)


@dataclass(slots=True)
class CanonicalPost:
    platform: PlatformType
    external_post_id: str
    published_at: datetime
    media_type: str
    caption: str = ""
    hashtags: list[str] = field(default_factory=list)
    permalink: str | None = None
    thumbnail_url: str | None = None
    likes: int | None = None
    comments: int | None = None
    shares: int | None = None
    reposts: int | None = None
    saves: int | None = None
    views: int | None = None
    video_views: int | None = None
    watch_time_seconds: int | None = None
    reach: int | None = None
    impressions: int | None = None
    raw_metrics: dict = field(default_factory=dict)


@dataclass(slots=True)
class CanonicalGA4Day:
    metric_date: date
    active_users: int | None = None
    total_users: int | None = None
    new_users: int | None = None
    sessions: int | None = None
    engaged_sessions: int | None = None
    engagement_rate: float | None = None
    page_views: int | None = None
    avg_engagement_time_sec: float | None = None
    bounce_rate: float | None = None
    conversions: int | None = None
    breakdowns: dict = field(default_factory=dict)


@dataclass(slots=True)
class CanonicalGA4BreakdownRow:
    metric_date: date
    breakdown_type: str
    dimension_key: str
    dimension_meta: dict = field(default_factory=dict)
    active_users: int | None = None
    sessions: int | None = None
    engaged_sessions: int | None = None
    page_views: int | None = None
    engagement_rate: float | None = None


class BaseConnector(ABC):
    """Abstract connector interface implemented by each external platform integration."""

    platform: PlatformType

    @abstractmethod
    async def fetch_daily_snapshot(self, external_account_id: str, access_token: str) -> CanonicalSnapshot:
        """Fetch latest daily account-level metrics."""

    @abstractmethod
    async def fetch_posts(self, external_account_id: str, access_token: str, limit: int = 50) -> list[CanonicalPost]:
        """Fetch recent posts/videos with engagement metrics."""
