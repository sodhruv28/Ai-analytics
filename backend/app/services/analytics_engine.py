from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from statistics import median
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.analytics import (
    AccountDailySnapshot,
    ConnectedAccount,
    GA4Breakdown,
    GA4DailyMetric,
    PlatformType,
    SocialPost,
)


def _date_range_bounds(start_date: date, end_date: date) -> tuple[datetime, datetime]:
    start_dt = datetime.combine(start_date, time.min, tzinfo=UTC)
    end_dt = datetime.combine(end_date, time.max, tzinfo=UTC)
    return start_dt, end_dt


def _post_engagements(post: SocialPost) -> int | None:
    """
    Calculate total post engagements without double-counting LinkedIn reposts/shares.

    Formula: likes + comments + (reposts if reposts is not None else shares) + saves
    Returns None if all interaction fields are unavailable (NULL).
    """
    share_component = post.reposts if post.reposts is not None else post.shares
    parts = [v for v in (post.likes, post.comments, share_component, post.saves) if v is not None]
    if not parts:
        return None
    return sum(max(v, 0) for v in parts)


def _post_visibility_denominator(post: SocialPost) -> tuple[str, int] | tuple[None, None]:
    """
    Choose the platform-appropriate visibility denominator without conflating reach and impressions.

    - Instagram / Facebook: prefer `reach` (unique accounts), fall back to `views`.
    - LinkedIn: use `impressions` (total displays), never `reach`.
    """
    if post.platform == PlatformType.LINKEDIN:
        if post.impressions is not None and post.impressions > 0:
            return "impressions", post.impressions
        if post.views is not None and post.views > 0:
            return "views", post.views
        return None, None

    if post.reach is not None and post.reach > 0:
        return "reach", post.reach
    if post.views is not None and post.views > 0:
        return "views", post.views
    if post.impressions is not None and post.impressions > 0:
        return "impressions", post.impressions
    return None, None


def _compute_aggregate_engagement_rate(posts: list[SocialPost]) -> float | None:
    """
    Aggregate Engagement Rate (%) over a collection of posts.

    Formula:
      aggregate_engagement_rate = (sum(post_engagements) / sum(visibility_denominator)) * 100
    Only posts with both non-null engagements and positive denominator contribute.
    Returns None when no valid denominator exists.
    """
    total_eng = 0
    total_denom = 0
    for post in posts:
        _, denom = _post_visibility_denominator(post)
        eng = _post_engagements(post)
        if denom is not None and denom > 0 and eng is not None:
            total_eng += eng
            total_denom += denom
    if total_denom <= 0:
        return None
    return round((total_eng / total_denom) * 100.0, 2)


async def get_overview_kpis(
    db: AsyncSession,
    workspace_id: UUID,
    start_date: date,
    end_date: date,
) -> dict:
    """
    Compute deterministic cross-platform overview KPIs for a workspace.

    Unavailable metrics remain None rather than being coerced to 0.
    Reach (IG/FB unique viewers) and Impressions (LinkedIn displays) are kept distinct.
    """
    start_dt, end_dt = _date_range_bounds(start_date, end_date)

    # Latest follower snapshot per account up to end_date (avoids double-counting daily rows)
    latest_subq = (
        select(
            AccountDailySnapshot.account_id,
            func.max(AccountDailySnapshot.snapshot_date).label("max_date"),
        )
        .where(
            AccountDailySnapshot.workspace_id == workspace_id,
            AccountDailySnapshot.snapshot_date <= end_date,
        )
        .group_by(AccountDailySnapshot.account_id)
        .subquery()
    )
    snap_rows = (
        await db.execute(
            select(AccountDailySnapshot)
            .join(
                latest_subq,
                (AccountDailySnapshot.account_id == latest_subq.c.account_id)
                & (AccountDailySnapshot.snapshot_date == latest_subq.c.max_date),
            )
            .where(AccountDailySnapshot.workspace_id == workspace_id)
        )
    ).scalars().all()

    followers_by_platform: dict[str, int | None] = {}
    for snap in snap_rows:
        pname = snap.platform.value
        if snap.followers_count is not None:
            followers_by_platform[pname] = (followers_by_platform.get(pname) or 0) + snap.followers_count
        elif pname not in followers_by_platform:
            followers_by_platform[pname] = None

    known_followers = [v for v in followers_by_platform.values() if v is not None]
    total_followers: int | None = sum(known_followers) if known_followers else None

    # Last synced timestamp per platform
    acc_rows = (
        await db.execute(
            select(ConnectedAccount.platform, func.max(ConnectedAccount.last_synced_at))
            .where(ConnectedAccount.workspace_id == workspace_id)
            .group_by(ConnectedAccount.platform)
        )
    ).all()
    last_synced_by_platform = {r[0].value: r[1].isoformat() if r[1] else None for r in acc_rows}

    posts = list(
        (
            await db.execute(
                select(SocialPost).where(
                    SocialPost.workspace_id == workspace_id,
                    SocialPost.published_at >= start_dt,
                    SocialPost.published_at <= end_dt,
                )
            )
        )
        .scalars()
        .all()
    )

    posts_by_platform: dict[str, list[SocialPost]] = defaultdict(list)
    for post in posts:
        posts_by_platform[post.platform.value].append(post)

    # Period follower growth per platform from AccountDailySnapshot
    period_snaps = list(
        (
            await db.execute(
                select(AccountDailySnapshot)
                .where(
                    AccountDailySnapshot.workspace_id == workspace_id,
                    AccountDailySnapshot.snapshot_date >= start_date,
                    AccountDailySnapshot.snapshot_date <= end_date,
                )
                .order_by(AccountDailySnapshot.snapshot_date.asc())
            )
        )
        .scalars()
        .all()
    )
    gained_by_platform: dict[str, int | None] = {}
    snaps_by_plat_acc: dict[tuple[str, UUID], list[AccountDailySnapshot]] = defaultdict(list)
    for s in period_snaps:
        snaps_by_plat_acc[(s.platform.value, s.account_id)].append(s)

    for (pname, _acc_id), acc_list in snaps_by_plat_acc.items():
        gains = [s.followers_gained for s in acc_list if s.followers_gained is not None]
        if gains:
            gained_by_platform[pname] = (gained_by_platform.get(pname) or 0) + sum(gains)
        elif (
            len(acc_list) >= 2
            and acc_list[-1].followers_count is not None
            and acc_list[0].followers_count is not None
        ):
            delta = acc_list[-1].followers_count - acc_list[0].followers_count
            gained_by_platform[pname] = (gained_by_platform.get(pname) or 0) + delta
        elif pname not in gained_by_platform:
            gained_by_platform[pname] = None

    all_platforms = sorted(set(posts_by_platform.keys()) | set(followers_by_platform.keys()))
    platform_breakdown: list[dict] = []

    best_platform: str | None = None
    best_score = -1

    for pname in all_platforms:
        p_posts = posts_by_platform.get(pname, [])
        views_vals = [p.views for p in p_posts if p.views is not None]
        reach_vals = [p.reach for p in p_posts if p.reach is not None]
        imp_vals = [p.impressions for p in p_posts if p.impressions is not None]
        eng_vals = [e for p in p_posts if (e := _post_engagements(p)) is not None]

        p_views = sum(views_vals) if views_vals else None
        p_reach = sum(reach_vals) if reach_vals else None
        p_impressions = sum(imp_vals) if imp_vals else None
        p_engagements = sum(eng_vals) if eng_vals else None
        p_er = _compute_aggregate_engagement_rate(p_posts)
        p_followers = followers_by_platform.get(pname)
        p_gained = gained_by_platform.get(pname)
        p_growth_pct: float | None = None
        if p_followers is not None and p_gained is not None and (p_followers - p_gained) > 0:
            p_growth_pct = round((p_gained / (p_followers - p_gained)) * 100.0, 2)

        score = p_engagements if p_engagements is not None else (p_views or p_impressions or p_reach or -1)
        if score > best_score and len(p_posts) > 0:
            best_score = score
            best_platform = pname

        platform_breakdown.append(
            {
                "platform": pname,
                "followers": p_followers,
                "followers_gained": p_gained,
                "growth_percent": p_growth_pct,
                "posts": len(p_posts),
                "views": p_views,
                "reach": p_reach,
                "impressions": p_impressions,
                "engagements": p_engagements,
                "avg_engagement_rate": p_er,
                "last_synced_at": last_synced_by_platform.get(pname),
            }
        )

    all_views = [p.views for p in posts if p.views is not None]
    all_reach = [p.reach for p in posts if p.reach is not None]
    all_imp = [p.impressions for p in posts if p.impressions is not None]
    all_eng = [e for p in posts if (e := _post_engagements(p)) is not None]

    # GA4 website aggregate
    ga4_rows = list(
        (
            await db.execute(
                select(GA4DailyMetric).where(
                    GA4DailyMetric.workspace_id == workspace_id,
                    GA4DailyMetric.metric_date >= start_date,
                    GA4DailyMetric.metric_date <= end_date,
                )
            )
        )
        .scalars()
        .all()
    )
    ga_sessions = [r.sessions for r in ga4_rows if r.sessions is not None]
    ga_active = [r.active_users for r in ga4_rows if r.active_users is not None]
    ga_total_users = [r.total_users for r in ga4_rows if r.total_users is not None]
    ga_page_views = [r.page_views for r in ga4_rows if r.page_views is not None]

    return {
        "start_date": start_date,
        "end_date": end_date,
        "total_followers": total_followers,
        "total_views": sum(all_views) if all_views else None,
        "total_reach": sum(all_reach) if all_reach else None,
        "total_impressions": sum(all_imp) if all_imp else None,
        "total_engagements": sum(all_eng) if all_eng else None,
        "avg_engagement_rate": _compute_aggregate_engagement_rate(posts),
        "total_posts": len(posts),
        "website_sessions": sum(ga_sessions) if ga_sessions else None,
        "website_users": sum(ga_active) if ga_active else (sum(ga_total_users) if ga_total_users else None),
        "website_page_views": sum(ga_page_views) if ga_page_views else None,
        "best_platform": best_platform,
        "platform_breakdown": platform_breakdown,
    }


async def _compute_single_metric(
    db: AsyncSession,
    workspace_id: UUID,
    metric: str,
    start_date: date,
    end_date: date,
    platform: PlatformType | None = None,
) -> float | None:
    start_dt, end_dt = _date_range_bounds(start_date, end_date)

    if metric in ("views", "reach", "impressions", "engagements", "posts"):
        stmt = select(SocialPost).where(
            SocialPost.workspace_id == workspace_id,
            SocialPost.published_at >= start_dt,
            SocialPost.published_at <= end_dt,
        )
        if platform is not None:
            stmt = stmt.where(SocialPost.platform == platform)
        posts = list((await db.execute(stmt)).scalars().all())
        if metric == "posts":
            return float(len(posts))
        if metric == "engagements":
            vals = [e for p in posts if (e := _post_engagements(p)) is not None]
            return float(sum(vals)) if vals else None
        vals = [getattr(p, metric) for p in posts if getattr(p, metric) is not None]
        return float(sum(vals)) if vals else None

    if metric in ("sessions", "users", "active_users", "page_views", "engaged_sessions"):
        col_map = {
            "sessions": GA4DailyMetric.sessions,
            "users": GA4DailyMetric.total_users,
            "active_users": GA4DailyMetric.active_users,
            "page_views": GA4DailyMetric.page_views,
            "engaged_sessions": GA4DailyMetric.engaged_sessions,
        }
        rows = (
            await db.execute(
                select(col_map[metric]).where(
                    GA4DailyMetric.workspace_id == workspace_id,
                    GA4DailyMetric.metric_date >= start_date,
                    GA4DailyMetric.metric_date <= end_date,
                )
            )
        ).scalars().all()
        valid = [v for v in rows if v is not None]
        return float(sum(valid)) if valid else None

    raise ValueError(f"Unsupported comparison metric: {metric}")


async def compare_periods(
    db: AsyncSession,
    workspace_id: UUID,
    metric: str,
    current_start: date,
    current_end: date,
    previous_start: date,
    previous_end: date,
    platform: PlatformType | None = None,
) -> dict:
    """
    Compare a metric across two date ranges.

    Formulas:
      delta_absolute = current_value - previous_value
      delta_percent  = ((current_value - previous_value) / previous_value) * 100  (when previous_value > 0)
    Returns None for deltas if either period lacks data.
    """
    current_val = await _compute_single_metric(db, workspace_id, metric, current_start, current_end, platform)
    previous_val = await _compute_single_metric(db, workspace_id, metric, previous_start, previous_end, platform)

    if current_val is not None and previous_val is not None:
        delta_abs: float | None = round(current_val - previous_val, 2)
        delta_pct: float | None = (
            round(((current_val - previous_val) / previous_val) * 100.0, 2) if previous_val > 0 else None
        )
    else:
        delta_abs = None
        delta_pct = None

    return {
        "metric": metric,
        "platform": platform.value if platform else None,
        "current_start": current_start,
        "current_end": current_end,
        "previous_start": previous_start,
        "previous_end": previous_end,
        "current_value": current_val,
        "previous_value": previous_val,
        "delta_absolute": delta_abs,
        "delta_percent": delta_pct,
    }


def _period_bucket_key(d: date, granularity: str) -> str:
    if granularity == "daily":
        return d.isoformat()
    if granularity == "weekly":
        iso_year, iso_week, _ = d.isocalendar()
        return f"{iso_year}-W{iso_week:02d}"
    if granularity == "monthly":
        return f"{d.year}-{d.month:02d}"
    raise ValueError(f"Unsupported granularity: {granularity}")


async def get_follower_growth(
    db: AsyncSession,
    workspace_id: UUID,
    granularity: str = "daily",
    platform: PlatformType | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    """
    Calculate daily, weekly, or monthly follower growth from AccountDailySnapshot rows.

    Formula per period bucket & account:
      growth = end_followers - start_followers (when >= 2 follower_count snapshots exist)
      or sum(followers_gained) if the platform API provided direct daily gain values.
    Returns None for growth when historical baseline is unavailable.
    """
    resolved_end = end_date or date.today()
    resolved_start = start_date or (resolved_end - timedelta(days=30))

    stmt = (
        select(AccountDailySnapshot)
        .where(
            AccountDailySnapshot.workspace_id == workspace_id,
            AccountDailySnapshot.snapshot_date >= resolved_start,
            AccountDailySnapshot.snapshot_date <= resolved_end,
        )
        .order_by(AccountDailySnapshot.snapshot_date.asc())
    )
    if platform is not None:
        stmt = stmt.where(AccountDailySnapshot.platform == platform)

    snapshots = list((await db.execute(stmt)).scalars().all())

    by_account: dict[UUID, list[AccountDailySnapshot]] = defaultdict(list)
    for snap in snapshots:
        by_account[snap.account_id].append(snap)

    buckets: dict[str, dict] = {}
    for acc_snaps in by_account.values():
        acc_snaps.sort(key=lambda s: s.snapshot_date)
        by_bucket: dict[str, list[AccountDailySnapshot]] = defaultdict(list)
        for s in acc_snaps:
            by_bucket[_period_bucket_key(s.snapshot_date, granularity)].append(s)

        prev_end_followers: int | None = None
        for bucket_key in sorted(by_bucket.keys()):
            group = by_bucket[bucket_key]
            end_snap = group[-1]
            start_snap = group[0]
            gained_values = [s.followers_gained for s in group if s.followers_gained is not None]

            bucket_growth: int | None = None
            if gained_values and (granularity == "daily" or prev_end_followers is None):
                bucket_growth = sum(gained_values)
            elif end_snap.followers_count is not None and prev_end_followers is not None:
                bucket_growth = end_snap.followers_count - prev_end_followers
            elif (
                len(group) >= 2
                and end_snap.followers_count is not None
                and start_snap.followers_count is not None
            ):
                bucket_growth = end_snap.followers_count - start_snap.followers_count

            if end_snap.followers_count is not None:
                prev_end_followers = end_snap.followers_count

            entry = buckets.setdefault(
                bucket_key,
                {
                    "period": bucket_key,
                    "followers_end": 0,
                    "has_followers": False,
                    "followers_gained": 0,
                    "has_growth": False,
                },
            )
            if end_snap.followers_count is not None:
                entry["followers_end"] += end_snap.followers_count
                entry["has_followers"] = True
            if bucket_growth is not None:
                entry["followers_gained"] += bucket_growth
                entry["has_growth"] = True

    series = []
    for key in sorted(buckets.keys()):
        b = buckets[key]
        series.append(
            {
                "period": b["period"],
                "followers_end": b["followers_end"] if b["has_followers"] else None,
                "followers_gained": b["followers_gained"] if b["has_growth"] else None,
            }
        )

    return {
        "granularity": granularity,
        "platform": platform.value if platform else "all",
        "start_date": resolved_start.isoformat(),
        "end_date": resolved_end.isoformat(),
        "series": series,
    }


async def get_posts(
    db: AsyncSession,
    workspace_id: UUID,
    platform: PlatformType | None = None,
    sort_by: str = "engagement",
    topic: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = 20,
) -> list[SocialPost]:
    """Retrieve posts scoped to workspace with optional date-range, platform, and topic filters."""
    stmt = select(SocialPost).where(SocialPost.workspace_id == workspace_id)
    if platform is not None:
        stmt = stmt.where(SocialPost.platform == platform)
    if topic:
        stmt = stmt.where(SocialPost.ai_topic == topic)
    if start_date is not None:
        start_dt, _ = _date_range_bounds(start_date, start_date)
        stmt = stmt.where(SocialPost.published_at >= start_dt)
    if end_date is not None:
        _, end_dt = _date_range_bounds(end_date, end_date)
        stmt = stmt.where(SocialPost.published_at <= end_dt)

    eng_expr = (
        func.coalesce(SocialPost.likes, 0)
        + func.coalesce(SocialPost.comments, 0)
        + func.coalesce(SocialPost.reposts, SocialPost.shares, 0)
        + func.coalesce(SocialPost.saves, 0)
    )
    order_map = {
        "engagement": eng_expr.desc(),
        "engagement_rate": func.coalesce(SocialPost.engagement_rate, -1.0).desc(),
        "views": func.coalesce(SocialPost.views, -1).desc(),
        "reach": func.coalesce(SocialPost.reach, -1).desc(),
        "impressions": func.coalesce(SocialPost.impressions, -1).desc(),
        "likes": func.coalesce(SocialPost.likes, -1).desc(),
        "comments": func.coalesce(SocialPost.comments, -1).desc(),
        "viral_score": func.coalesce(SocialPost.viral_score, -1.0).desc(),
        "recent": SocialPost.published_at.desc(),
    }
    stmt = stmt.order_by(order_map.get(sort_by, order_map["engagement"])).limit(limit)
    return list((await db.execute(stmt)).scalars().all())


async def get_content_performance(
    db: AsyncSession,
    workspace_id: UUID,
    group_by: str = "media_type",
    platform: PlatformType | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    """
    Compare content performance grouped by `media_type` or `ai_topic`.

    Metrics reported per group keep reach, impressions, and views distinct.
    """
    if group_by not in ("media_type", "ai_topic"):
        raise ValueError("group_by must be 'media_type' or 'ai_topic'")

    resolved_end = end_date or date.today()
    resolved_start = start_date or (resolved_end - timedelta(days=30))
    start_dt, end_dt = _date_range_bounds(resolved_start, resolved_end)

    stmt = select(SocialPost).where(
        SocialPost.workspace_id == workspace_id,
        SocialPost.published_at >= start_dt,
        SocialPost.published_at <= end_dt,
    )
    if platform is not None:
        stmt = stmt.where(SocialPost.platform == platform)

    posts = list((await db.execute(stmt)).scalars().all())
    grouped: dict[str, list[SocialPost]] = defaultdict(list)
    for p in posts:
        key = (p.media_type if group_by == "media_type" else (p.ai_topic or "unclassified"))
        grouped[key].append(p)

    breakdown: list[dict] = []
    for key, g_posts in grouped.items():
        eng_vals = [e for p in g_posts if (e := _post_engagements(p)) is not None]
        views_vals = [p.views for p in g_posts if p.views is not None]
        reach_vals = [p.reach for p in g_posts if p.reach is not None]
        imp_vals = [p.impressions for p in g_posts if p.impressions is not None]

        breakdown.append(
            {
                "group": key,
                "post_count": len(g_posts),
                "total_engagements": sum(eng_vals) if eng_vals else None,
                "median_views": round(float(median(views_vals)), 2) if views_vals else None,
                "median_reach": round(float(median(reach_vals)), 2) if reach_vals else None,
                "median_impressions": round(float(median(imp_vals)), 2) if imp_vals else None,
                "aggregate_engagement_rate": _compute_aggregate_engagement_rate(g_posts),
            }
        )

    breakdown.sort(key=lambda r: r["total_engagements"] or -1, reverse=True)

    sentiment_counts = {"positive": 0, "neutral": 0, "negative": 0}
    for p in posts:
        s = (p.ai_sentiment or "").lower()
        if s in sentiment_counts:
            sentiment_counts[s] += 1
    sent_total = sum(sentiment_counts.values())
    sentiment_breakdown = {
        "total": sent_total,
        "positive": sentiment_counts["positive"],
        "neutral": sentiment_counts["neutral"],
        "negative": sentiment_counts["negative"],
        "positive_pct": round((sentiment_counts["positive"] / sent_total) * 100.0, 1) if sent_total > 0 else None,
        "neutral_pct": round((sentiment_counts["neutral"] / sent_total) * 100.0, 1) if sent_total > 0 else None,
        "negative_pct": round((sentiment_counts["negative"] / sent_total) * 100.0, 1) if sent_total > 0 else None,
    }

    return {
        "group_by": group_by,
        "platform": platform.value if platform else "all",
        "start_date": resolved_start.isoformat(),
        "end_date": resolved_end.isoformat(),
        "groups": breakdown,
        "sentiment": sentiment_breakdown,
    }


async def get_engagement_series(
    db: AsyncSession,
    workspace_id: UUID,
    days: int = 30,
    platform: PlatformType | None = None,
) -> dict:
    """
    Aggregate post likes, comments, and shares/reposts into chronological buckets for engagement charts.
    """
    end_d = date.today()
    start_d = end_d - timedelta(days=days)
    start_dt, end_dt = _date_range_bounds(start_d, end_d)

    stmt = (
        select(SocialPost)
        .where(
            SocialPost.workspace_id == workspace_id,
            SocialPost.published_at >= start_dt,
            SocialPost.published_at <= end_dt,
        )
        .order_by(SocialPost.published_at.asc())
    )
    if platform is not None:
        stmt = stmt.where(SocialPost.platform == platform)

    posts = list((await db.execute(stmt)).scalars().all())
    granularity = "monthly" if days >= 180 else "weekly"
    buckets: dict[str, dict] = {}
    for p in posts:
        b_key = _period_bucket_key(p.published_at.date(), granularity)
        entry = buckets.setdefault(b_key, {"period": b_key, "likes": 0, "comments": 0, "shares": 0})
        if p.likes is not None:
            entry["likes"] += p.likes
        if p.comments is not None:
            entry["comments"] += p.comments
        share_val = p.reposts if p.reposts is not None else p.shares
        if share_val is not None:
            entry["shares"] += share_val

    return {
        "days": days,
        "granularity": granularity,
        "platform": platform.value if platform else "all",
        "series": [buckets[k] for k in sorted(buckets.keys())],
    }


async def recompute_viral_scores(db: AsyncSession, workspace_id: UUID, account_id: UUID) -> int:
    """
    Compute median-based viral_score for posts of an account.

    Formula:
      viral_score = post_visibility / median(account_or_format_visibility)
    Uses media_type-specific median when >= 3 posts share that media_type (so Reels
    and static images do not distort each other); otherwise falls back to account median.
    Sets viral_score = None if visibility baseline is unavailable.
    """
    posts = list(
        (
            await db.execute(
                select(SocialPost).where(
                    SocialPost.workspace_id == workspace_id,
                    SocialPost.account_id == account_id,
                )
            )
        )
        .scalars()
        .all()
    )
    if not posts:
        return 0

    def _visibility(p: SocialPost) -> int | None:
        _, denom = _post_visibility_denominator(p)
        if denom is not None:
            return denom
        return _post_engagements(p)

    by_format: dict[str, list[int]] = defaultdict(list)
    all_values: list[int] = []
    for p in posts:
        v = _visibility(p)
        if v is not None and v > 0:
            by_format[p.media_type].append(v)
            all_values.append(v)

    account_baseline = median(all_values) if all_values else 0
    format_baselines = {fmt: median(vals) for fmt, vals in by_format.items() if len(vals) >= 3}

    for post in posts:
        v = _visibility(post)
        baseline = format_baselines.get(post.media_type, account_baseline)
        if v is not None and baseline > 0:
            post.viral_score = round(v / baseline, 2)
        else:
            post.viral_score = None

    await db.flush()
    return len(posts)


async def analyze_viral_outliers(
    db: AsyncSession,
    workspace_id: UUID,
    platform: PlatformType | None = None,
    threshold_multiplier: float = 2.0,
    limit: int = 10,
) -> dict:
    """Identify viral outlier posts (>= threshold_multiplier x median) and summarize patterns."""
    stmt = (
        select(SocialPost)
        .where(
            SocialPost.workspace_id == workspace_id,
            SocialPost.viral_score.is_not(None),
            SocialPost.viral_score >= threshold_multiplier,
        )
        .order_by(SocialPost.viral_score.desc())
        .limit(limit)
    )
    if platform is not None:
        stmt = stmt.where(SocialPost.platform == platform)

    outliers = list((await db.execute(stmt)).scalars().all())
    topic_counts: dict[str, int] = {}
    media_counts: dict[str, int] = {}
    for p in outliers:
        t = p.ai_topic or "unclassified"
        topic_counts[t] = topic_counts.get(t, 0) + 1
        media_counts[p.media_type] = media_counts.get(p.media_type, 0) + 1

    return {
        "threshold_multiplier": threshold_multiplier,
        "outlier_count": len(outliers),
        "top_topics": topic_counts,
        "media_type_mix": media_counts,
        "posts": [
            {
                "id": str(p.id),
                "platform": p.platform.value,
                "published_at": p.published_at.isoformat(),
                "media_type": p.media_type,
                "caption_preview": p.caption[:160],
                "views": p.views,
                "reach": p.reach,
                "impressions": p.impressions,
                "likes": p.likes,
                "comments": p.comments,
                "engagement_rate": p.engagement_rate,
                "viral_score": p.viral_score,
                "ai_topic": p.ai_topic,
            }
            for p in outliers
        ],
    }


async def get_website_analytics(
    db: AsyncSession,
    workspace_id: UUID,
    start_date: date,
    end_date: date,
    granularity: str = "daily",
) -> dict:
    """
    Return GA4 website overview, time-bucketed series (daily/weekly/monthly),
    traffic channel/source breakdowns, and top landing pages.
    """
    rows = list(
        (
            await db.execute(
                select(GA4DailyMetric)
                .where(
                    GA4DailyMetric.workspace_id == workspace_id,
                    GA4DailyMetric.metric_date >= start_date,
                    GA4DailyMetric.metric_date <= end_date,
                )
                .order_by(GA4DailyMetric.metric_date.asc())
            )
        )
        .scalars()
        .all()
    )

    def _sum_opt(attr: str) -> int | None:
        vals = [getattr(r, attr) for r in rows if getattr(r, attr) is not None]
        return sum(vals) if vals else None

    total_sessions = _sum_opt("sessions")
    engaged_sessions = _sum_opt("engaged_sessions")
    engagement_rate = (
        round((engaged_sessions / total_sessions) * 100.0, 2)
        if engaged_sessions is not None and total_sessions and total_sessions > 0
        else None
    )
    eng_times = [r.avg_engagement_time_sec for r in rows if r.avg_engagement_time_sec is not None]

    # Time series rollup (daily / weekly / monthly)
    bucket_rows: dict[str, list[GA4DailyMetric]] = defaultdict(list)
    for r in rows:
        bucket_rows[_period_bucket_key(r.metric_date, granularity)].append(r)

    series = []
    for bucket_key in sorted(bucket_rows.keys()):
        grp = bucket_rows[bucket_key]
        b_sess = [g.sessions for g in grp if g.sessions is not None]
        b_eng_sess = [g.engaged_sessions for g in grp if g.engaged_sessions is not None]
        b_active = [g.active_users for g in grp if g.active_users is not None]
        b_users = [g.total_users for g in grp if g.total_users is not None]
        b_pv = [g.page_views for g in grp if g.page_views is not None]
        b_conv = [g.conversions for g in grp if g.conversions is not None]

        sess_sum = sum(b_sess) if b_sess else None
        eng_sess_sum = sum(b_eng_sess) if b_eng_sess else None
        b_er = (
            round((eng_sess_sum / sess_sum) * 100.0, 2)
            if eng_sess_sum is not None and sess_sum and sess_sum > 0
            else None
        )
        series.append(
            {
                "period": bucket_key,
                "date": grp[0].metric_date.isoformat(),
                "sessions": sess_sum,
                "engaged_sessions": eng_sess_sum,
                "engagement_rate": b_er,
                "active_users": sum(b_active) if b_active else None,
                "total_users": sum(b_users) if b_users else None,
                "page_views": sum(b_pv) if b_pv else None,
                "conversions": sum(b_conv) if b_conv else None,
            }
        )

    # Traffic source & landing page breakdowns from GA4Breakdown
    breakdown_rows = list(
        (
            await db.execute(
                select(GA4Breakdown).where(
                    GA4Breakdown.workspace_id == workspace_id,
                    GA4Breakdown.metric_date >= start_date,
                    GA4Breakdown.metric_date <= end_date,
                )
            )
        )
        .scalars()
        .all()
    )

    channels_agg: dict[str, dict] = {}
    sources_agg: dict[str, dict] = {}
    pages_agg: dict[str, dict] = {}

    for b in breakdown_rows:
        if b.breakdown_type == "traffic_source":
            meta = b.dimension_meta or {}
            channel = meta.get("channel_group", "Unassigned")
            src_med = meta.get("source_medium", b.dimension_key)

            for target, key, extra in (
                (channels_agg, channel, {"channel": channel}),
                (
                    sources_agg,
                    src_med,
                    {
                        "source_medium": src_med,
                        "source": meta.get("source"),
                        "medium": meta.get("medium"),
                        "channel": channel,
                    },
                ),
            ):
                entry = target.setdefault(
                    key, {**extra, "sessions": 0, "engaged_sessions": 0, "active_users": 0}
                )
                entry["sessions"] += b.sessions or 0
                entry["engaged_sessions"] += b.engaged_sessions or 0
                entry["active_users"] += b.active_users or 0

        elif b.breakdown_type == "landing_page":
            entry = pages_agg.setdefault(
                b.dimension_key,
                {"landing_page": b.dimension_key, "page_views": 0, "sessions": 0, "active_users": 0},
            )
            entry["page_views"] += b.page_views or 0
            entry["sessions"] += b.sessions or 0
            entry["active_users"] += b.active_users or 0

    for coll in (channels_agg, sources_agg):
        for entry in coll.values():
            entry["engagement_rate"] = (
                round((entry["engaged_sessions"] / entry["sessions"]) * 100.0, 2)
                if entry["sessions"] > 0
                else None
            )

    return {
        "granularity": granularity,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "totals": {
            "active_users": _sum_opt("active_users"),
            "total_users": _sum_opt("total_users"),
            "new_users": _sum_opt("new_users"),
            "sessions": total_sessions,
            "engaged_sessions": engaged_sessions,
            "engagement_rate": engagement_rate,
            "page_views": _sum_opt("page_views"),
            "conversions": _sum_opt("conversions"),
            "avg_engagement_time_sec": round(sum(eng_times) / len(eng_times), 2) if eng_times else None,
        },
        "daily_series": series,
        "channels": sorted(channels_agg.values(), key=lambda x: x["sessions"], reverse=True),
        "traffic_sources": sorted(sources_agg.values(), key=lambda x: x["sessions"], reverse=True)[:25],
        "landing_pages": sorted(pages_agg.values(), key=lambda x: x["page_views"], reverse=True)[:25],
    }
