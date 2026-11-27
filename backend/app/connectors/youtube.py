from datetime import date, datetime

import httpx

from app.connectors.base import BaseConnector, CanonicalPost, CanonicalSnapshot
from app.connectors.normalizer import extract_hashtags
from app.models.analytics import PlatformType


class YouTubeConnector(BaseConnector):
    """YouTube Data API v3 connector for channel snapshots and video performance."""

    platform = PlatformType.YOUTUBE
    DATA_API_BASE = "https://www.googleapis.com/youtube/v3"

    async def fetch_daily_snapshot(self, external_account_id: str, access_token: str) -> CanonicalSnapshot:
        headers = {"Authorization": f"Bearer {access_token}"}
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(
                f"{self.DATA_API_BASE}/channels",
                params={"part": "statistics,snippet", "id": external_account_id},
                headers=headers,
            )
            resp.raise_for_status()
            items = resp.json().get("items", [])
            if not items:
                return CanonicalSnapshot(platform=PlatformType.YOUTUBE, snapshot_date=date.today())
            stats = items[0].get("statistics", {})
            return CanonicalSnapshot(
                platform=PlatformType.YOUTUBE,
                snapshot_date=date.today(),
                followers_count=int(stats.get("subscriberCount", 0)),
                views=int(stats.get("viewCount", 0)),
                raw_metrics=items[0],
            )

    async def fetch_posts(self, external_account_id: str, access_token: str, limit: int = 25) -> list[CanonicalPost]:
        headers = {"Authorization": f"Bearer {access_token}"}
        async with httpx.AsyncClient(timeout=30.0) as client:
            search_resp = await client.get(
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
            search_resp.raise_for_status()
            video_ids = [item["id"]["videoId"] for item in search_resp.json().get("items", []) if item.get("id", {}).get("videoId")]
            if not video_ids:
                return []

            videos_resp = await client.get(
                f"{self.DATA_API_BASE}/videos",
                params={"part": "snippet,statistics", "id": ",".join(video_ids)},
                headers=headers,
            )
            videos_resp.raise_for_status()
            posts: list[CanonicalPost] = []
            for item in videos_resp.json().get("items", []):
                snippet = item.get("snippet", {})
                stats = item.get("statistics", {})
                caption = f"{snippet.get('title', '')}\n{snippet.get('description', '')}".strip()
                published = datetime.fromisoformat(snippet["publishedAt"])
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
                        likes=int(stats.get("likeCount", 0)),
                        comments=int(stats.get("commentCount", 0)),
                        views=int(stats.get("viewCount", 0)),
                        raw_metrics=item,
                    )
                )
            return posts
