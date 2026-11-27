"""Phase 2: nullable unavailable metrics, distinct reach/impressions, GA4 breakdowns.

Revision ID: 0002_phase2_analytics_accuracy
Revises: 0001_initial_schema
Create Date: 2026-11-27
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_phase2_analytics_accuracy"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

JSONB = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    with op.batch_alter_table("account_daily_snapshots") as batch_op:
        batch_op.alter_column("followers_count", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("followers_gained", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("reach", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("views", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("engagements", existing_type=sa.Integer(), nullable=True)
        batch_op.add_column(sa.Column("impressions", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("page_views", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("page_visitors", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("metrics_updated_at", sa.DateTime(timezone=True), nullable=True))

    with op.batch_alter_table("social_posts") as batch_op:
        batch_op.alter_column("likes", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("comments", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("shares", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("saves", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("views", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("reach", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("engagement_rate", existing_type=sa.Float(), nullable=True)
        batch_op.alter_column("viral_score", existing_type=sa.Float(), nullable=True)
        batch_op.add_column(sa.Column("reposts", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("video_views", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("watch_time_seconds", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("impressions", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("metrics_updated_at", sa.DateTime(timezone=True), nullable=True))

    with op.batch_alter_table("ga4_daily_metrics") as batch_op:
        batch_op.alter_column("sessions", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("total_users", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("new_users", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("page_views", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("avg_engagement_time_sec", existing_type=sa.Float(), nullable=True)
        batch_op.alter_column("bounce_rate", existing_type=sa.Float(), nullable=True)
        batch_op.alter_column("conversions", existing_type=sa.Integer(), nullable=True)
        batch_op.add_column(sa.Column("active_users", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("engaged_sessions", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("engagement_rate", sa.Float(), nullable=True))
        batch_op.add_column(sa.Column("metrics_updated_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "ga4_breakdowns",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "workspace_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "account_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("connected_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("metric_date", sa.Date(), nullable=False),
        sa.Column("breakdown_type", sa.String(length=40), nullable=False),
        sa.Column("dimension_key", sa.String(length=500), nullable=False),
        sa.Column("dimension_meta", JSONB, nullable=False),
        sa.Column("active_users", sa.Integer(), nullable=True),
        sa.Column("sessions", sa.Integer(), nullable=True),
        sa.Column("engaged_sessions", sa.Integer(), nullable=True),
        sa.Column("page_views", sa.Integer(), nullable=True),
        sa.Column("engagement_rate", sa.Float(), nullable=True),
        sa.Column("metrics_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            "account_id",
            "metric_date",
            "breakdown_type",
            "dimension_key",
            name="uq_ga4_breakdown_daily",
        ),
    )
    op.create_index("ix_ga4_breakdowns_workspace_id", "ga4_breakdowns", ["workspace_id"])
    op.create_index("ix_ga4_breakdowns_account_id", "ga4_breakdowns", ["account_id"])
    op.create_index("ix_ga4_breakdowns_metric_date", "ga4_breakdowns", ["metric_date"])
    op.create_index("ix_ga4_breakdowns_breakdown_type", "ga4_breakdowns", ["breakdown_type"])


def downgrade() -> None:
    op.drop_table("ga4_breakdowns")

    with op.batch_alter_table("ga4_daily_metrics") as batch_op:
        batch_op.drop_column("metrics_updated_at")
        batch_op.drop_column("engagement_rate")
        batch_op.drop_column("engaged_sessions")
        batch_op.drop_column("active_users")

    with op.batch_alter_table("social_posts") as batch_op:
        batch_op.drop_column("metrics_updated_at")
        batch_op.drop_column("impressions")
        batch_op.drop_column("watch_time_seconds")
        batch_op.drop_column("video_views")
        batch_op.drop_column("reposts")

    with op.batch_alter_table("account_daily_snapshots") as batch_op:
        batch_op.drop_column("metrics_updated_at")
        batch_op.drop_column("page_visitors")
        batch_op.drop_column("page_views")
        batch_op.drop_column("impressions")
