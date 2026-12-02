import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.connectors.ga4 import GA4Connector
from app.connectors.http_client import PermissionDeniedError, RateLimitError, TokenExpiredError
from app.connectors.linkedin import LinkedInConnector
from app.connectors.meta import MetaConnector
from app.connectors.normalizer import compute_engagement_rate
from app.connectors.youtube import YouTubeConnector
from app.core.security import decrypt_secret
from app.models.analytics import (
    AccountDailySnapshot,
    AccountStatus,
    ConnectedAccount,
    GA4Breakdown,
    GA4DailyMetric,
    PlatformType,
    SocialPost,
    SyncJob,
    SyncStatus,
)
from app.services import analytics_engine, content_analyzer
from app.services.oauth_service import refresh_oauth_access_token

logger = logging.getLogger(__name__)


async def _run_platform_sync(
    db: AsyncSession,
    account: ConnectedAccount,
    token: str,
    now: datetime,
) -> int:
    """Execute connector API pulls and persist normalized metrics/posts for one account."""
    records_synced = 0

    if account.platform == PlatformType.GA4:
        ga4 = GA4Connector()
        days = await ga4.fetch_daily_metrics(account.external_account_id, token)
        for day in days:
            existing = (
                await db.execute(
                    select(GA4DailyMetric).where(
                        GA4DailyMetric.account_id == account.id,
                        GA4DailyMetric.metric_date == day.metric_date,
                    )
                )
            ).scalar_one_or_none()
            if existing is None:
                existing = GA4DailyMetric(
                    workspace_id=account.workspace_id,
                    account_id=account.id,
                    metric_date=day.metric_date,
                )
                db.add(existing)
            existing.active_users = day.active_users
            existing.total_users = day.total_users
            existing.new_users = day.new_users
            existing.sessions = day.sessions
            existing.engaged_sessions = day.engaged_sessions
            existing.engagement_rate = day.engagement_rate
            existing.page_views = day.page_views
            existing.avg_engagement_time_sec = day.avg_engagement_time_sec
            existing.bounce_rate = day.bounce_rate
            existing.conversions = day.conversions
            existing.breakdowns = day.breakdowns
            existing.metrics_updated_at = now
            records_synced += 1

        traffic_rows = await ga4.fetch_traffic_breakdowns(account.external_account_id, token)
        page_rows = await ga4.fetch_landing_page_breakdowns(account.external_account_id, token)
        for br in [*traffic_rows, *page_rows]:
            br_row = (
                await db.execute(
                    select(GA4Breakdown).where(
                        GA4Breakdown.account_id == account.id,
                        GA4Breakdown.metric_date == br.metric_date,
                        GA4Breakdown.breakdown_type == br.breakdown_type,
                        GA4Breakdown.dimension_key == br.dimension_key,
                    )
                )
            ).scalar_one_or_none()
            if br_row is None:
                br_row = GA4Breakdown(
                    workspace_id=account.workspace_id,
                    account_id=account.id,
                    metric_date=br.metric_date,
                    breakdown_type=br.breakdown_type,
                    dimension_key=br.dimension_key,
                )
                db.add(br_row)
            br_row.dimension_meta = br.dimension_meta
            br_row.active_users = br.active_users
            br_row.sessions = br.sessions
            br_row.engaged_sessions = br.engaged_sessions
            br_row.page_views = br.page_views
            br_row.engagement_rate = br.engagement_rate
            br_row.metrics_updated_at = now
            records_synced += 1
        return records_synced

    if account.platform in (
        PlatformType.INSTAGRAM,
        PlatformType.FACEBOOK,
        PlatformType.LINKEDIN,
        PlatformType.YOUTUBE,
    ):
        if account.platform == PlatformType.LINKEDIN:
            connector = LinkedInConnector()
        elif account.platform == PlatformType.YOUTUBE:
            connector = YouTubeConnector()
        else:
            connector = MetaConnector(account.platform)
        snapshot = await connector.fetch_daily_snapshot(account.external_account_id, token)

        # Derive followers_gained from previous chronological snapshot when API doesn't expose it
        derived_gain = snapshot.followers_gained
        if derived_gain is None and snapshot.followers_count is not None:
            prev_snap = (
                await db.execute(
                    select(AccountDailySnapshot)
                    .where(
                        AccountDailySnapshot.account_id == account.id,
                        AccountDailySnapshot.snapshot_date < snapshot.snapshot_date,
                        AccountDailySnapshot.followers_count.is_not(None),
                    )
                    .order_by(AccountDailySnapshot.snapshot_date.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if prev_snap is not None and prev_snap.followers_count is not None:
                derived_gain = snapshot.followers_count - prev_snap.followers_count

        snap_row = (
            await db.execute(
                select(AccountDailySnapshot).where(
                    AccountDailySnapshot.account_id == account.id,
                    AccountDailySnapshot.snapshot_date == snapshot.snapshot_date,
                )
            )
        ).scalar_one_or_none()
        if snap_row is None:
            snap_row = AccountDailySnapshot(
                workspace_id=account.workspace_id,
                account_id=account.id,
                platform=account.platform,
                snapshot_date=snapshot.snapshot_date,
            )
            db.add(snap_row)
        snap_row.followers_count = snapshot.followers_count
        snap_row.followers_gained = derived_gain
        snap_row.reach = snapshot.reach
        snap_row.impressions = snapshot.impressions
        snap_row.views = snapshot.views
        snap_row.engagements = snapshot.engagements
        snap_row.page_views = snapshot.page_views
        snap_row.page_visitors = snapshot.page_visitors
        snap_row.metrics_updated_at = now
        snap_row.raw_metrics = snapshot.raw_metrics
        records_synced += 1

        posts = await connector.fetch_posts(account.external_account_id, token)
        for p in posts:
            post_row = (
                await db.execute(
                    select(SocialPost).where(
                        SocialPost.account_id == account.id,
                        SocialPost.external_post_id == p.external_post_id,
                    )
                )
            ).scalar_one_or_none()
            is_new = post_row is None
            if is_new:
                post_row = SocialPost(
                    workspace_id=account.workspace_id,
                    account_id=account.id,
                    platform=account.platform,
                    external_post_id=p.external_post_id,
                    published_at=p.published_at,
                )
                db.add(post_row)

            post_row.media_type = p.media_type
            post_row.caption = p.caption
            post_row.hashtags = p.hashtags
            post_row.permalink = p.permalink
            post_row.thumbnail_url = p.thumbnail_url
            post_row.likes = p.likes
            post_row.comments = p.comments
            post_row.shares = p.shares
            post_row.reposts = p.reposts
            post_row.saves = p.saves
            post_row.views = p.views
            post_row.video_views = p.video_views
            post_row.watch_time_seconds = p.watch_time_seconds
            post_row.reach = p.reach
            post_row.impressions = p.impressions
            post_row.engagement_rate = compute_engagement_rate(
                p.likes,
                p.comments,
                p.shares,
                p.saves,
                p.reach,
                p.views,
                impressions=p.impressions,
                reposts=p.reposts,
            )
            post_row.metrics_updated_at = now
            post_row.raw_metrics = p.raw_metrics
            if is_new or not post_row.ai_topic:
                tags = await content_analyzer.analyze_post_content(p.caption, p.media_type)
                post_row.ai_topic = tags["ai_topic"]
                post_row.ai_format_style = tags["ai_format_style"]
                post_row.ai_sentiment = tags["ai_sentiment"]
                post_row.ai_summary = tags["ai_summary"]
            records_synced += 1

        await db.flush()
        await analytics_engine.recompute_viral_scores(db, account.workspace_id, account.id)
        return records_synced

    raise ValueError(f"Live API sync is not enabled for {account.platform.value} in this phase.")


async def sync_connected_account(db: AsyncSession, account: ConnectedAccount) -> SyncJob:
    """
    Pull latest metrics and posts for Instagram, Facebook, GA4, or LinkedIn.

    Automatically refreshes expired OAuth access tokens when a refresh token is stored,
    preserves existing historical records if sync fails, and isolates errors per account.
    """
    now = datetime.now(UTC)
    account_id = account.id
    workspace_id = account.workspace_id
    platform_val = account.platform.value
    job = SyncJob(
        workspace_id=workspace_id,
        account_id=account_id,
        status=SyncStatus.RUNNING,
        started_at=now,
    )
    db.add(job)
    await db.flush()

    records_synced = 0
    try:
        token = decrypt_secret(account.encrypted_access_token)
        if not token:
            raise ValueError("Missing access token for connected account")

        # Proactively refresh token if expired or expiring within 5 minutes
        if (
            account.encrypted_refresh_token
            and account.token_expires_at is not None
            and account.token_expires_at <= now + timedelta(minutes=5)
        ):
            refreshed = await refresh_oauth_access_token(db, account)
            if refreshed:
                token = refreshed

        try:
            records_synced = await _run_platform_sync(db, account, token, now)
        except TokenExpiredError:
            refreshed = await refresh_oauth_access_token(db, account)
            if not refreshed:
                raise
            await db.rollback()
            refreshed_acct = await db.get(ConnectedAccount, account_id)
            if refreshed_acct is None:
                raise
            job = SyncJob(
                workspace_id=workspace_id,
                account_id=account_id,
                status=SyncStatus.RUNNING,
                started_at=now,
            )
            db.add(job)
            await db.flush()
            records_synced = await _run_platform_sync(db, refreshed_acct, refreshed, now)
            account = refreshed_acct

        account.status = AccountStatus.CONNECTED
        account.last_synced_at = now
        account.sync_error = None
        job.status = SyncStatus.SUCCESS
        job.records_synced = records_synced
        job.finished_at = datetime.now(UTC)
    except TokenExpiredError as exc:
        await db.rollback()
        refreshed_account = await db.get(ConnectedAccount, account_id)
        if refreshed_account is not None:
            refreshed_account.status = AccountStatus.EXPIRED
            refreshed_account.sync_error = str(exc)
        job = SyncJob(
            workspace_id=workspace_id,
            account_id=account_id,
            status=SyncStatus.FAILED,
            started_at=now,
            finished_at=datetime.now(UTC),
            records_synced=0,
            error_message=str(exc),
        )
        db.add(job)
    except (PermissionDeniedError, RateLimitError, Exception) as exc:  # noqa: BLE001 - isolate sync failure per account
        await db.rollback()
        logger.warning("Account sync failed for %s (%s): %s", account_id, platform_val, exc)
        refreshed_account = await db.get(ConnectedAccount, account_id)
        if refreshed_account is not None:
            refreshed_account.status = AccountStatus.ERROR
            refreshed_account.sync_error = str(exc)
        job = SyncJob(
            workspace_id=workspace_id,
            account_id=account_id,
            status=SyncStatus.FAILED,
            started_at=now,
            finished_at=datetime.now(UTC),
            records_synced=0,
            error_message=str(exc),
        )
        db.add(job)

    await db.commit()
    await db.refresh(job)
    return job


async def sync_all_active_accounts(db_factory) -> None:
    """Background worker entrypoint to refresh all connected accounts independently."""
    async with db_factory() as db:
        account_ids = (
            await db.execute(
                select(ConnectedAccount.id).where(ConnectedAccount.status != AccountStatus.DISCONNECTED)
            )
        ).scalars().all()

    for acc_id in account_ids:
        async with db_factory() as acc_db:
            try:
                account = await acc_db.get(ConnectedAccount, acc_id)
                if account is not None and account.status != AccountStatus.DISCONNECTED:
                    await sync_connected_account(acc_db, account)
            except Exception:
                logger.exception("Unexpected error syncing account %s", acc_id)
                await acc_db.rollback()
