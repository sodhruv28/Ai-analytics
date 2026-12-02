from datetime import UTC, date, datetime

import httpx

from app.connectors.base import BaseConnector, CanonicalPost, CanonicalSnapshot
from app.connectors.http_client import request_with_retries
from app.connectors.normalizer import extract_hashtags
from app.models.analytics import PlatformType


def _opt_int(stats: dict, key: str) -> int | None:
    raw = stats.get(key)
    if raw is None or raw == "":
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


class YouTubeConnector(BaseConnector):
    """YouTube Data API v3 connector for channel snapshots and video performance."""

    platform = PlatformType.YOUTUBE
    DATA_API_BASE = "https://www.googleapis.com/youtube/v3"

    async def fetch_daily_snapshot(
        self, external_account_id: str, access_token: str
    ) -> CanonicalSnapshot:
        headers = {"Authorization": f"Bearer {access_token}"}
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await request_with_retries(
                client,
                "GET",
                f"{self.DATA_API_BASE}/channels",
                params={"part": "statistics,snippet", "id": external_account_id},
                headers=headers,
            )
            items = resp.json().get("items", [])
            if not items:
                return CanonicalSnapshot(platform=PlatformType.YOUTUBE, snapshot_date=date.today())
            stats = items[0].get("statistics", {})
            followers = (
                None
                if stats.get("hiddenSubscriberCount")
                else _opt_int(stats, "subscriberCount")
            )
            return CanonicalSnapshot(
                platform=PlatformType.YOUTUBE,
                snapshot_date=date.today(),
                followers_count=followers,
                views=_opt_int(stats, "viewCount"),
                raw_metrics=items[0],
            )

    async def fetch_posts(
        self, external_account_id: str, access_token: str, limit: int = 25
    ) -> list[CanonicalPost]:
        headers = {"Authorization": f"Bearer {access_token}"}
        async with httpx.AsyncClient(timeout=30.0) as client:
            search_resp = await request_with_retries(
                client,
                "GET",
                f"{self.DATA_API_BASE}/search",
                params={
                    "part": "id,snippet",
                    "channelId": external_account_id,
                    "order": "date",
                    "type": "video",
                    "maxResults": min(limit, 50),
                },
                headers=headers,
            )
            video_ids = [
                item["id"]["videoId"]
                for item in search_resp.json().get("items", [])
                if item.get("id", {}).get("videoId")
            ]
            if not video_ids:
                return []

            videos_resp = await request_with_retries(
                client,
                "GET",
                f"{self.DATA_API_BASE}/videos",
                params={"part": "snippet,statistics", "id": ",".join(video_ids)},
                headers=headers,
            )
            posts: list[CanonicalPost] = []
            for item in videos_resp.json().get("items", []):
                snippet = item.get("snippet", {})
                stats = item.get("statistics", {})
                caption = f"{snippet.get('title', '')}\n{snippet.get('description', '')}".strip()
                published = datetime.fromisoformat(snippet["publishedAt"]).astimezone(UTC)
                vid_views = _opt_int(stats, "viewCount")
                posts.append(
                    CanonicalPost(
                        platform=PlatformType.YOUTUBE,
                        external_post_id=item["id"],
                        published_at=published,
                        media_type="video",
                        caption=caption,
                        hashtags=extract_hashtags(caption),
                        permalink=f"https://www.youtube.com/watch?v={item['id']}",
                        thumbnail_url=snippet.get("thumbnails", {}).get("high", {}).get("url"),
                        likes=_opt_int(stats, "likeCount"),
                        comments=_opt_int(stats, "commentCount"),
                        views=vid_views,
                        video_views=vid_views,
                        raw_metrics=item,
                    )
                )
            return posts
