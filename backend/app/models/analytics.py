import enum
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, JSONBCompat, UUIDTimestampMixin


class PlatformType(str, enum.Enum):
    INSTAGRAM = "instagram"
    FACEBOOK = "facebook"
    YOUTUBE = "youtube"
    LINKEDIN = "linkedin"
    GA4 = "ga4"


class AccountStatus(str, enum.Enum):
    CONNECTED = "connected"
    EXPIRED = "expired"
    ERROR = "error"
    DISCONNECTED = "disconnected"


class SyncStatus(str, enum.Enum):
    PENDING = "pending"
    RUNNING = "running"
    SUCCESS = "success"
    FAILED = "failed"


class ConnectedAccount(UUIDTimestampMixin, Base):
    """External platform account linked to a workspace with encrypted OAuth tokens."""

    __tablename__ = "connected_accounts"
    __table_args__ = (
        UniqueConstraint("workspace_id", "platform", "external_account_id", name="uq_workspace_platform_account"),
    )

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    platform: Mapped[PlatformType] = mapped_column(
        Enum(PlatformType, name="platform_type"), nullable=False, index=True
    )
    external_account_id: Mapped[str] = mapped_column(String(200), nullable=False)
    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    encrypted_access_token: Mapped[str] = mapped_column(Text, default="", nullable=False)
    encrypted_refresh_token: Mapped[str] = mapped_column(Text, default="", nullable=False)
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[AccountStatus] = mapped_column(
        Enum(AccountStatus, name="account_status"),
        default=AccountStatus.CONNECTED,
        nullable=False,
    )
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sync_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    account_metadata: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)

    snapshots: Mapped[list["AccountDailySnapshot"]] = relationship(
        back_populates="account", cascade="all, delete-orphan"
    )
    posts: Mapped[list["SocialPost"]] = relationship(
        back_populates="account", cascade="all, delete-orphan"
    )


class AccountDailySnapshot(UUIDTimestampMixin, Base):
    """Daily account-level time-series snapshot. Missing/unavailable metrics are NULL."""

    __tablename__ = "account_daily_snapshots"
    __table_args__ = (
        UniqueConstraint("account_id", "snapshot_date", name="uq_account_snapshot_date"),
    )

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("connected_accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    platform: Mapped[PlatformType] = mapped_column(
        Enum(PlatformType, name="platform_type"), nullable=False, index=True
    )
    snapshot_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    followers_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    followers_gained: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reach: Mapped[int | None] = mapped_column(Integer, nullable=True)
    impressions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    views: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engagements: Mapped[int | None] = mapped_column(Integer, nullable=True)
    page_views: Mapped[int | None] = mapped_column(Integer, nullable=True)
    page_visitors: Mapped[int | None] = mapped_column(Integer, nullable=True)
    metrics_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    raw_metrics: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)

    account: Mapped["ConnectedAccount"] = relationship(back_populates="snapshots")


class SocialPost(UUIDTimestampMixin, Base):
    """Unified canonical post record across Instagram, Facebook, and LinkedIn. Unavailable metrics are NULL."""

    __tablename__ = "social_posts"
    __table_args__ = (
        UniqueConstraint("account_id", "external_post_id", name="uq_account_external_post"),
    )

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("connected_accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    platform: Mapped[PlatformType] = mapped_column(
        Enum(PlatformType, name="platform_type"), nullable=False, index=True
    )
    external_post_id: Mapped[str] = mapped_column(String(200), nullable=False)
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    media_type: Mapped[str] = mapped_column(String(40), default="post", nullable=False)
    caption: Mapped[str] = mapped_column(Text, default="", nullable=False)
    hashtags: Mapped[list] = mapped_column(JSONBCompat, default=list, nullable=False)
    permalink: Mapped[str | None] = mapped_column(Text, nullable=True)
    thumbnail_url: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Canonical metrics (NULL when unavailable from official API)
    likes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    comments: Mapped[int | None] = mapped_column(Integer, nullable=True)
    shares: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reposts: Mapped[int | None] = mapped_column(Integer, nullable=True)
    saves: Mapped[int | None] = mapped_column(Integer, nullable=True)
    views: Mapped[int | None] = mapped_column(Integer, nullable=True)
    video_views: Mapped[int | None] = mapped_column(Integer, nullable=True)
    watch_time_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reach: Mapped[int | None] = mapped_column(Integer, nullable=True)
    impressions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engagement_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    viral_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    metrics_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Pre-computed AI content intelligence
    ai_topic: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    ai_format_style: Mapped[str | None] = mapped_column(String(80), nullable=True)
    ai_sentiment: Mapped[str | None] = mapped_column(String(40), nullable=True)
    ai_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_metrics: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)

    account: Mapped["ConnectedAccount"] = relationship(back_populates="posts")


class GA4DailyMetric(UUIDTimestampMixin, Base):
    """Daily Google Analytics 4 overview metrics per connected GA4 property."""

    __tablename__ = "ga4_daily_metrics"
    __table_args__ = (UniqueConstraint("account_id", "metric_date", name="uq_ga4_account_date"),)

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("connected_accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    metric_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    active_users: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_users: Mapped[int | None] = mapped_column(Integer, nullable=True)
    new_users: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sessions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engaged_sessions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engagement_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    page_views: Mapped[int | None] = mapped_column(Integer, nullable=True)
    avg_engagement_time_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    bounce_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    conversions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    metrics_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    breakdowns: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)


class GA4Breakdown(UUIDTimestampMixin, Base):
    """Daily GA4 traffic-source and landing-page breakdowns scoped by date and property."""

    __tablename__ = "ga4_breakdowns"
    __table_args__ = (
        UniqueConstraint(
            "account_id",
            "metric_date",
            "breakdown_type",
            "dimension_key",
            name="uq_ga4_breakdown_daily",
        ),
    )

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("connected_accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    metric_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    breakdown_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    dimension_key: Mapped[str] = mapped_column(String(500), nullable=False)
    dimension_meta: Mapped[dict] = mapped_column(JSONBCompat, default=dict, nullable=False)
    active_users: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sessions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engaged_sessions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    page_views: Mapped[int | None] = mapped_column(Integer, nullable=True)
    engagement_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    metrics_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SyncJob(UUIDTimestampMixin, Base):
    """Tracks background and manual platform sync executions."""

    __tablename__ = "sync_jobs"

    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("connected_accounts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    status: Mapped[SyncStatus] = mapped_column(
        Enum(SyncStatus, name="sync_status"), default=SyncStatus.PENDING, nullable=False
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    records_synced: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
