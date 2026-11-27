import logging
from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote, urlencode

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


def _org_urn(external_account_id: str) -> str:
    if external_account_id.startswith("urn:li:organization:"):
        return external_account_id
    return f"urn:li:organization:{external_account_id}"


def _ms_to_utc_datetime(ms: int | None) -> datetime:
    if not ms:
        return datetime.now(UTC)
    return datetime.fromtimestamp(ms / 1000.0, tz=UTC)


class LinkedInConnector(BaseConnector):
    """
    Official LinkedIn Community Management API connector.

    Required LinkedIn Developer Product & Permissions:
      - Product: Community Management API (requires LinkedIn app review/approval)
      - Scope: rw_organization_admin (plus r_organization_social)
      - User Role: Authenticated user must hold ADMINISTRATOR role on the Organization Page.
    """

    platform = PlatformType.LINKEDIN
    REST_BASE = "https://api.linkedin.com/rest"
    OAUTH_BASE = "https://www.linkedin.com/oauth/v2"

    def _headers(self, access_token: str) -> dict[str, str]:
        settings = get_settings()
        return {
            "Authorization": f"Bearer {access_token}",
            "LinkedIn-Version": settings.LINKEDIN_API_VERSION,
            "X-Restli-Protocol-Version": "2.0.0",
        }

    @classmethod
    def build_authorization_url(cls, state: str) -> str:
        """Build 3-legged LinkedIn OAuth authorization URL for organization admin access."""
        settings = get_settings()
        if not settings.LINKEDIN_CLIENT_ID:
            raise ValueError("LINKEDIN_CLIENT_ID is not configured")
        query = urlencode(
            {
                "response_type": "code",
                "client_id": settings.LINKEDIN_CLIENT_ID,
                "redirect_uri": settings.LINKEDIN_REDIRECT_URI,
                "state": state,
                "scope": "rw_organization_admin r_organization_social",
            }
        )
        return f"{cls.OAUTH_BASE}/authorization?{query}"

    async def exchange_code_for_token(self, code: str) -> dict:
        settings = get_settings()
        if not settings.LINKEDIN_CLIENT_ID or not settings.LINKEDIN_CLIENT_SECRET:
            raise ValueError("LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET must be configured")
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await request_with_retries(
                client,
                "POST",
                f"{self.OAUTH_BASE}/accessToken",
                params={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": settings.LINKEDIN_REDIRECT_URI,
                    "client_id": settings.LINKEDIN_CLIENT_ID,
                    "client_secret": settings.LINKEDIN_CLIENT_SECRET,
                },
            )
            return resp.json()

    async def get_authorized_organizations(self, access_token: str) -> list[dict]:
        """Retrieve organizations where the authorized user holds ADMINISTRATOR role."""
        headers = self._headers(access_token)
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await request_with_retries(
                client,
                "GET",
                f"{self.REST_BASE}/organizationAcls",
                params={"q": "roleAssignee", "role": "ADMINISTRATOR", "state": "APPROVED"},
                headers=headers,
            )
            elements = resp.json().get("elements", [])
            orgs: list[dict] = []
            for el in elements:
                urn = el.get("organization")
                if not urn:
                    continue
                org_id = urn.split(":")[-1]
                name = urn
                try:
                    org_resp = await request_with_retries(
                        client, "GET", f"{self.REST_BASE}/organizations/{org_id}", headers=headers
                    )
                    name = org_resp.json().get("localizedName") or org_id
                except (ConnectorError, httpx.HTTPStatusError):
                    pass
                orgs.append({"organization_urn": urn, "organization_id": org_id, "name": name})
            return orgs

    async def fetch_daily_snapshot(self, external_account_id: str, access_token: str) -> CanonicalSnapshot:
        urn = _org_urn(external_account_id)
        encoded_urn = quote(urn, safe="")
        headers = self._headers(access_token)
        today = date.today()
        start_ms = int((datetime.combine(today - timedelta(days=1), datetime.min.time(), tzinfo=UTC)).timestamp() * 1000)
        end_ms = int((datetime.combine(today, datetime.max.time(), tzinfo=UTC)).timestamp() * 1000)

        async with httpx.AsyncClient(timeout=30.0) as client:
            followers_count: int | None = None
            followers_gained: int | None = None
            page_views: int | None = None
            page_visitors: int | None = None
            raw_payload: dict = {}

            # Total followers via networkSizes
            net_resp = await request_with_retries(
                client,
                "GET",
                f"{self.REST_BASE}/networkSizes/{encoded_urn}",
                params={"edgeType": "CompanyFollowedByMember"},
                headers=headers,
            )
            net_data = net_resp.json()
            raw_payload["network_size"] = net_data
            if "firstDegreeSize" in net_data:
                followers_count = int(net_data["firstDegreeSize"])

            # Time-bound follower gains
            try:
                fol_resp = await request_with_retries(
                    client,
                    "GET",
                    (
                        f"{self.REST_BASE}/organizationalEntityFollowerStatistics"
                        f"?q=organizationalEntity&organizationalEntity={encoded_urn}"
                        f"&timeIntervals=(timeRange:(start:{start_ms},end:{end_ms}),timeGranularityType:DAY)"
                    ),
                    headers=headers,
                )
                fol_elements = fol_resp.json().get("elements", [])
                raw_payload["follower_stats"] = fol_elements
                if fol_elements:
                    gains = fol_elements[-1].get("followerGains", {})
                    organic = gains.get("organicFollowerGain")
                    paid = gains.get("paidFollowerGain")
                    if organic is not None or paid is not None:
                        followers_gained = int(organic or 0) + int(paid or 0)
            except (TokenExpiredError, RateLimitError, PermissionDeniedError):
                raise
            except (ConnectorError, httpx.HTTPStatusError) as exc:
                logger.debug("LinkedIn follower gains unavailable for %s: %s", urn, exc)

            # Time-bound page views & visitors
            try:
                page_resp = await request_with_retries(
                    client,
                    "GET",
                    (
                        f"{self.REST_BASE}/organizationPageStatistics"
                        f"?q=organization&organization={encoded_urn}"
                        f"&timeIntervals=(timeRange:(start:{start_ms},end:{end_ms}),timeGranularityType:DAY)"
                    ),
                    headers=headers,
                )
                page_elements = page_resp.json().get("elements", [])
                raw_payload["page_stats"] = page_elements
                if page_elements:
                    views_obj = page_elements[-1].get("totalPageStatistics", {}).get("views", {})
                    all_views = views_obj.get("allPageViews", {})
                    if "pageViews" in all_views:
                        page_views = int(all_views["pageViews"])
                    if "uniquePageViews" in all_views:
                        page_visitors = int(all_views["uniquePageViews"])
            except (TokenExpiredError, RateLimitError, PermissionDeniedError):
                raise
            except (ConnectorError, httpx.HTTPStatusError) as exc:
                logger.debug("LinkedIn page statistics unavailable for %s: %s", urn, exc)

            return CanonicalSnapshot(
                platform=PlatformType.LINKEDIN,
                snapshot_date=today,
                followers_count=followers_count,
                followers_gained=followers_gained,
                page_views=page_views,
                page_visitors=page_visitors,
                raw_metrics=raw_payload,
            )

    async def fetch_posts(self, external_account_id: str, access_token: str, limit: int = 50) -> list[CanonicalPost]:
        urn = _org_urn(external_account_id)
        encoded_urn = quote(urn, safe="")
        headers = self._headers(access_token)
        page_size = min(limit, 25)
        raw_posts: list[dict] = []
        start = 0

        async with httpx.AsyncClient(timeout=30.0) as client:
            while len(raw_posts) < limit:
                resp = await request_with_retries(
                    client,
                    "GET",
                    f"{self.REST_BASE}/posts",
                    params={"author": urn, "q": "author", "count": page_size, "start": start},
                    headers=headers,
                )
                elements = resp.json().get("elements", [])
                if not elements:
                    break
                raw_posts.extend(elements)
                if len(elements) < page_size:
                    break
                start += len(elements)

            raw_posts = raw_posts[:limit]
            if not raw_posts:
                return []

            post_urns = [p["id"] for p in raw_posts if p.get("id")]
            stats_by_urn: dict[str, dict] = {}
            if post_urns:
                shares_param = ",".join(quote(u, safe="") for u in post_urns)
                stats_resp = await request_with_retries(
                    client,
                    "GET",
                    (
                        f"{self.REST_BASE}/organizationalEntityShareStatistics"
                        f"?q=organizationalEntity&organizationalEntity={encoded_urn}"
                        f"&shares=List({shares_param})"
                    ),
                    headers=headers,
                )
                for el in stats_resp.json().get("elements", []):
                    key = el.get("share") or el.get("ugcPost")
                    if key:
                        stats_by_urn[key] = el

        results: list[CanonicalPost] = []
        for item in raw_posts:
            post_urn = item["id"]
            caption = item.get("commentary") or ""
            published = _ms_to_utc_datetime(item.get("publishedAt") or item.get("createdAt"))
            content = item.get("content") or {}
            media_type = "video" if "media" in content and "video" in str(content["media"]).lower() else "post"

            stat_entry = stats_by_urn.get(post_urn, {})
            total_stats = stat_entry.get("totalShareStatistics", {})
            impressions = int(total_stats["impressionCount"]) if "impressionCount" in total_stats else None
            likes = int(total_stats["likeCount"]) if "likeCount" in total_stats else None
            comments = int(total_stats["commentCount"]) if "commentCount" in total_stats else None
            reposts = int(total_stats["shareCount"]) if "shareCount" in total_stats else None

            video_stats = stat_entry.get("videoStatistics") or {}
            video_views = int(video_stats["views"]) if "views" in video_stats else None
            watch_time_seconds = int(video_stats["watchTimeSeconds"]) if "watchTimeSeconds" in video_stats else None

            results.append(
                CanonicalPost(
                    platform=PlatformType.LINKEDIN,
                    external_post_id=post_urn,
                    published_at=published,
                    media_type=media_type,
                    caption=caption,
                    hashtags=extract_hashtags(caption),
                    permalink=f"https://www.linkedin.com/feed/update/{post_urn}/",
                    likes=likes,
                    comments=comments,
                    shares=reposts,
                    reposts=reposts,
                    video_views=video_views,
                    watch_time_seconds=watch_time_seconds,
                    impressions=impressions,
                    raw_metrics={"post": item, "statistics": stat_entry},
                )
            )
        return results
