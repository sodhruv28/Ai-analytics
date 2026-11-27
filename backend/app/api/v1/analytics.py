from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context
from app.db.session import get_db
from app.models.analytics import PlatformType
from app.schemas.analytics import OverviewKPIResponse, PeriodComparisonResponse, SocialPostResponse
from app.services import analytics_engine

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/overview", response_model=OverviewKPIResponse)
async def overview(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    resolved_end = end_date or date.today()
    resolved_start = start_date or (resolved_end - timedelta(days=30))
    return await analytics_engine.get_overview_kpis(db, ctx.workspace.id, resolved_start, resolved_end)


@router.get("/compare", response_model=PeriodComparisonResponse)
async def compare(
    metric: str = Query(default="views"),
    platform: PlatformType | None = Query(default=None),
    current_start: date = Query(...),
    current_end: date = Query(...),
    previous_start: date = Query(...),
    previous_end: date = Query(...),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await analytics_engine.compare_periods(
            db,
            ctx.workspace.id,
            metric=metric,
            current_start=current_start,
            current_end=current_end,
            previous_start=previous_start,
            previous_end=previous_end,
            platform=platform,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/growth")
async def follower_growth(
    granularity: str = Query(default="daily", pattern="^(daily|weekly|monthly)$"),
    platform: PlatformType | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    return await analytics_engine.get_follower_growth(
        db,
        ctx.workspace.id,
        granularity=granularity,
        platform=platform,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/posts", response_model=list[SocialPostResponse])
async def list_posts(
    platform: PlatformType | None = Query(default=None),
    sort_by: str = Query(default="engagement"),
    topic: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    posts = await analytics_engine.get_posts(
        db,
        ctx.workspace.id,
        platform=platform,
        sort_by=sort_by,
        topic=topic,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
    )
    return [
        SocialPostResponse(
            id=p.id,
            platform=p.platform,
            external_post_id=p.external_post_id,
            published_at=p.published_at,
            media_type=p.media_type,
            caption=p.caption,
            hashtags=p.hashtags,
            permalink=p.permalink,
            likes=p.likes,
            comments=p.comments,
            shares=p.shares,
            reposts=p.reposts,
            saves=p.saves,
            views=p.views,
            video_views=p.video_views,
            watch_time_seconds=p.watch_time_seconds,
            reach=p.reach,
            impressions=p.impressions,
            engagement_rate=p.engagement_rate,
            viral_score=p.viral_score,
            metrics_updated_at=p.metrics_updated_at,
            ai_topic=p.ai_topic,
            ai_format_style=p.ai_format_style,
            ai_sentiment=p.ai_sentiment,
            ai_summary=p.ai_summary,
        )
        for p in posts
    ]


@router.get("/content")
async def content_performance(
    group_by: str = Query(default="media_type", pattern="^(media_type|ai_topic)$"),
    platform: PlatformType | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    return await analytics_engine.get_content_performance(
        db,
        ctx.workspace.id,
        group_by=group_by,
        platform=platform,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/viral")
async def viral_outliers(
    platform: PlatformType | None = Query(default=None),
    threshold_multiplier: float = Query(default=2.0, ge=1.1, le=20.0),
    limit: int = Query(default=10, ge=1, le=50),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    return await analytics_engine.analyze_viral_outliers(
        db,
        ctx.workspace.id,
        platform=platform,
        threshold_multiplier=threshold_multiplier,
        limit=limit,
    )


@router.get("/website")
async def website_analytics(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    granularity: str = Query(default="daily", pattern="^(daily|weekly|monthly)$"),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    resolved_end = end_date or date.today()
    resolved_start = start_date or (resolved_end - timedelta(days=30))
    return await analytics_engine.get_website_analytics(
        db, ctx.workspace.id, resolved_start, resolved_end, granularity=granularity
    )


@router.get("/engagement-series")
async def engagement_series(
    days: int = Query(default=30, ge=7, le=365),
    platform: PlatformType | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    return await analytics_engine.get_engagement_series(
        db, ctx.workspace.id, days=days, platform=platform
    )
