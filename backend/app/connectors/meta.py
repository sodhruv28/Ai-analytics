import logging
from datetime import UTC, date, datetime
from typing import Any

import httpx

from app.connectors.base import BaseConnector, CanonicalPost, CanonicalSnapshot
from app.connectors.http_client import (
    ConnectorError,
    PermissionDeniedError,
    RateLimitError,
    TokenExpiredError,
    request_with_retries,
)
from app.connectors.normalizer import extract_hashtags
from app.core.config import get_settings
from app.models.analytics import PlatformType

logger = logging.getLogger(__name__)


def _extract_insight_value(data: list[dict], metric_name: str) -> int | None:
    """Extract latest integer value for a named metric from Meta insights response."""
    for item in data:
        if item.get("name") == metric_name:
            values = item.get("values") or []
            if values:
                raw = values[-1].get("value")
                if isinstance(raw, (int, float)):
                    return int(raw)
            if isinstance(item.get("total_value"), dict):
                val = item["total_value"].get("value")
                if isinstance(val, (int, float)):
                    return int(val)
    return None


class MetaConnector(BaseConnector):
    """Official Meta Graph API connector for Instagram Business and Facebook Pages."""

    def __init__(self, platform: PlatformType) -> None:
        if platform not in (PlatformType.INSTAGRAM, PlatformType.FACEBOOK):
            raise ValueError(f"Unsupported Meta platform: {platform}")
        self.platform = platform
        self.graph_version = get_settings().META_GRAPH_VERSION
        self.base_url = f"https://graph.facebook.com/{self.graph_version}"

    async def _safe_get_insights(
        self,
        client: httpx.AsyncClient,
        object_id: str,
        metrics: list[str],
        access_token: str,
        period: str | None = None,
    ) -> list[dict]:
        """
        Query Meta insights. Token/rate-limit/permission errors propagate;
        metric-level incompatibility (400 error #100) falls back to individual metric queries
        so supported metrics still succeed without inventing unsupported ones.
        """
        params: dict[str, Any] = {"metric": ",".join(metrics), "access_token": access_token}
        if period:
            params["period"] = period

        try:
            resp = await request_with_retries(client, "GET", f"{self.base_url}/{object_id}/insights", params=params)
            return resp.json().get("data", [])
        except (TokenExpiredError, RateLimitError, PermissionDeniedError):
            raise
        except (httpx.HTTPStatusError, ConnectorError) as exc:
            if len(metrics) <= 1:
                logger.debug("Meta insights unavailable for %s (%s): %s", object_id, metrics, exc)
                return []
            # Query individually so one deprecated/unsupported metric doesn't drop the rest
            collected: list[dict] = []
            for metric in metrics:
                single_params = {"metric": metric, "access_token": access_token}
                if period:
                    single_params["period"] = period
                try:
                    single_resp = await request_with_retries(
                        client, "GET", f"{self.base_url}/{object_id}/insights", params=single_params
                    )
                    collected.extend(single_resp.json().get("data", []))
                except (TokenExpiredError, RateLimitError, PermissionDeniedError):
                    raise
                except (httpx.HTTPStatusError, ConnectorError):
                    logger.debug("Meta metric %s unavailable for %s", metric, object_id)
            return collected

    async def fetch_daily_snapshot(self, external_account_id: str, access_token: str) -> CanonicalSnapshot:
        async with httpx.AsyncClient(timeout=30.0) as client:
            if self.platform == PlatformType.INSTAGRAM:
                profile_resp = await request_with_retries(
                    client,
                    "GET",
                    f"{self.base_url}/{external_account_id}",
                    params={"fields": "id,username,followers_count,media_count", "access_token": access_token},
                )
                profile = profile_resp.json()
                followers = int(profile["followers_count"]) if "followers_count" in profile else None

                insights = await self._safe_get_insights(
                    client,
                    external_account_id,
                    metrics=["reach", "views", "follower_count"],
                    access_token=access_token,
                    period="day",
                )
                reach = _extract_insight_value(insights, "reach")
                views = _extract_insight_value(insights, "views")
                followers_gained = _extract_insight_value(insights, "follower_count")

                return CanonicalSnapshot(
                    platform=PlatformType.INSTAGRAM,
                    snapshot_date=date.today(),
                    followers_count=followers,
                    followers_gained=followers_gained,
                    reach=reach,
                    views=views,
                    raw_metrics={"profile": profile, "insights": insights},
                )

            page_resp = await request_with_retries(
                client,
                "GET",
                f"{self.base_url}/{external_account_id}",
                params={"fields": "id,name,followers_count,fan_count", "access_token": access_token},
            )
            page = page_resp.json()
            raw_followers = page.get("followers_count")
            if raw_followers is None:
                raw_followers = page.get("fan_count")
            followers = int(raw_followers) if raw_followers is not None else None

            insights = await self._safe_get_insights(
                client,
                external_account_id,
                metrics=[
                    "page_total_media_view_unique",
                    "page_media_view",
                    "page_post_engagements",
                    "page_follows",
                ],
                access_token=access_token,
                period="day",
            )
            reach = _extract_insight_value(insights, "page_total_media_view_unique")
            views = _extract_insight_value(insights, "page_media_view")
            engagements = _extract_insight_value(insights, "page_post_engagements")
            if followers is None:
                followers = _extract_insight_value(insights, "page_follows")

            return CanonicalSnapshot(
                platform=PlatformType.FACEBOOK,
                snapshot_date=date.today(),
                followers_count=followers,
                reach=reach,
                views=views,
                engagements=engagements,
                raw_metrics={"page": page, "insights": insights},
            )

    async def _paginate_items(
        self,
        client: httpx.AsyncClient,
        initial_url: str,
        initial_params: dict[str, Any],
        limit: int,
    ) -> list[dict]:
        """Follow Meta cursor pagination (`paging.next`) up to `limit` records."""
        items: list[dict] = []
        next_url: str | None = initial_url
        params: dict[str, Any] | None = initial_params

        while next_url and len(items) < limit:
            resp = await request_with_retries(client, "GET", next_url, params=params)
            body = resp.json()
            batch = body.get("data", [])
            if not batch:
                break
            items.extend(batch)
            next_url = body.get("paging", {}).get("next")
            params = None  # paging.next already includes query params and token

        return items[:limit]

    async def fetch_posts(self, external_account_id: str, access_token: str, limit: int = 50) -> list[CanonicalPost]:
        page_size = min(limit, 25)
        async with httpx.AsyncClient(timeout=30.0) as client:
            if self.platform == PlatformType.INSTAGRAM:
                items = await self._paginate_items(
                    client,
                    f"{self.base_url}/{external_account_id}/media",
                    {
                        "fields": (
                            "id,caption,media_type,media_product_type,permalink,"
                            "thumbnail_url,media_url,timestamp,like_count,comments_count"
                        ),
                        "limit": page_size,
                        "access_token": access_token,
                    },
                    limit=limit,
                )
                posts: list[CanonicalPost] = []
                for item in items:
                    caption = item.get("caption") or ""
                    published = datetime.fromisoformat(item["timestamp"]).astimezone(UTC)
                    media_type = (item.get("media_product_type") or item.get("media_type") or "post").lower()
                    if media_type == "reels":
                        media_type = "reel"

                    insights = await self._safe_get_insights(
                        client,
                        item["id"],
                        metrics=["views", "reach", "saved", "shares"],
                        access_token=access_token,
                    )
                    views = _extract_insight_value(insights, "views")
                    reach = _extract_insight_value(insights, "reach")
                    saves = _extract_insight_value(insights, "saved")
                    shares = _extract_insight_value(insights, "shares")
                    video_views = views if media_type in ("reel", "video") else None

                    posts.append(
                        CanonicalPost(
                            platform=PlatformType.INSTAGRAM,
                            external_post_id=item["id"],
                            published_at=published,
                            media_type=media_type,
                            caption=caption,
                            hashtags=extract_hashtags(caption),
                            permalink=item.get("permalink"),
                            thumbnail_url=item.get("thumbnail_url") or item.get("media_url"),
                            likes=int(item["like_count"]) if "like_count" in item else None,
                            comments=int(item["comments_count"]) if "comments_count" in item else None,
                            shares=shares,
                            saves=saves,
                            views=views,
                            video_views=video_views,
                            reach=reach,
                            raw_metrics={"media": item, "insights": insights},
                        )
                    )
                return posts

            items = await self._paginate_items(
                client,
                f"{self.base_url}/{external_account_id}/posts",
                {
                    "fields": (
                        "id,message,created_time,permalink_url,shares,"
                        "reactions.summary(total_count),comments.summary(total_count),attachments{media_type,type}"
                    ),
                    "limit": page_size,
                    "access_token": access_token,
                },
                limit=limit,
            )
            posts = []
            for item in items:
                caption = item.get("message") or ""
                published = datetime.fromisoformat(item["created_time"]).astimezone(UTC)
                reactions_summary = item.get("reactions", {}).get("summary")
                comments_summary = item.get("comments", {}).get("summary")
                likes = int(reactions_summary["total_count"]) if reactions_summary and "total_count" in reactions_summary else None
                comments = int(comments_summary["total_count"]) if comments_summary and "total_count" in comments_summary else None
                shares = int(item["shares"]["count"]) if isinstance(item.get("shares"), dict) and "count" in item["shares"] else None

                attachments = item.get("attachments", {}).get("data", [])
                att_type = (attachments[0].get("media_type") or attachments[0].get("type") or "post").lower() if attachments else "post"
                is_video = "video" in att_type

                metric_names = ["post_total_media_view_unique", "post_media_view"]
                if is_video:
                    metric_names.append("post_video_views")

                insights = await self._safe_get_insights(
                    client,
                    item["id"],
                    metrics=metric_names,
                    access_token=access_token,
                )
                reach = _extract_insight_value(insights, "post_total_media_view_unique")
                views = _extract_insight_value(insights, "post_media_view")
                video_views = _extract_insight_value(insights, "post_video_views") if is_video else None

                posts.append(
                    CanonicalPost(
                        platform=PlatformType.FACEBOOK,
                        external_post_id=item["id"],
                        published_at=published,
                        media_type="video" if is_video else att_type,
                        caption=caption,
                        hashtags=extract_hashtags(caption),
                        permalink=item.get("permalink_url"),
                        likes=likes,
                        comments=comments,
                        shares=shares,
                        views=views,
                        video_views=video_views,
                        reach=reach,
                        raw_metrics={"post": item, "insights": insights},
                    )
                )
            return posts
