from datetime import UTC, date, datetime, timedelta
from unittest.mock import AsyncMock, patch
from uuid import UUID

import httpx
import pytest
from alembic.config import Config
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from alembic import command
from app.connectors.ga4 import GA4Connector
from app.connectors.http_client import PermissionDeniedError
from app.connectors.linkedin import LinkedInConnector
from app.connectors.meta import MetaConnector
from app.core.security import encrypt_secret
from app.models.analytics import (
    AccountDailySnapshot,
    AccountStatus,
    ConnectedAccount,
    GA4Breakdown,
    PlatformType,
    SocialPost,
    SyncStatus,
)
from app.services import sync_service


async def _register_company(client: AsyncClient, email: str = "owner@company.com") -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": "Owner",
            "password": "StrongPassword123!",
            "workspace_name": "Our Company",
            "workspace_type": "company",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _json_response(status_code: int, payload: dict, url: str = "https://api.example.com") -> httpx.Response:
    req = httpx.Request("GET", url)
    return httpx.Response(status_code=status_code, json=payload, request=req)


@pytest.mark.asyncio
async def test_instagram_connector_pagination_and_unavailable_nulls():
    connector = MetaConnector(PlatformType.INSTAGRAM)

    async def fake_request(self, method, url, **kwargs):
        params = kwargs.get("params") or {}
        if url.endswith("/ig_1") and "followers_count" in params.get("fields", ""):
            return _json_response(200, {"id": "ig_1", "username": "ourco", "followers_count": 5400})
        if url.endswith("/ig_1/insights"):
            return _json_response(
                200,
                {
                    "data": [
                        {"name": "reach", "values": [{"value": 1800}]},
                        {"name": "views", "values": [{"value": 2400}]},
                        {"name": "follower_count", "values": [{"value": 15}]},
                    ]
                },
            )
        if url.endswith("/ig_1/media"):
            return _json_response(
                200,
                {
                    "data": [
                        {
                            "id": "m1",
                            "caption": "Reel 1 #launch",
                            "media_type": "VIDEO",
                            "media_product_type": "REELS",
                            "timestamp": "2026-11-25T10:00:00+00:00",
                            "like_count": 120,
                            "comments_count": 15,
                        }
                    ],
                    "paging": {"next": "https://graph.facebook.com/v21.0/ig_1/media?after=c1"},
                },
            )
        if "after=c1" in url:
            return _json_response(
                200,
                {
                    "data": [
                        {
                            "id": "m2",
                            "caption": "Image 2",
                            "media_type": "IMAGE",
                            "timestamp": "2026-11-24T10:00:00+00:00",
                            "like_count": 40,
                            "comments_count": 4,
                        }
                    ]
                },
            )
        if url.endswith("/m1/insights"):
            return _json_response(
                200,
                {
                    "data": [
                        {"name": "views", "values": [{"value": 3000}]},
                        {"name": "reach", "values": [{"value": 2500}]},
                        {"name": "saved", "values": [{"value": 35}]},
                        {"name": "shares", "values": [{"value": 20}]},
                    ]
                },
            )
        if url.endswith("/m2/insights"):
            # Simulate unavailable insights for m2 -> must remain None, never 0
            return _json_response(200, {"data": []})
        raise AssertionError(f"Unexpected URL: {url}")

    with patch.object(httpx.AsyncClient, "request", new=fake_request):
        snap = await connector.fetch_daily_snapshot("ig_1", "tok")
        assert snap.followers_count == 5400
        assert snap.followers_gained == 15
        assert snap.reach == 1800
        assert snap.views == 2400

        posts = await connector.fetch_posts("ig_1", "tok", limit=10)
        assert len(posts) == 2
        assert posts[0].media_type == "reel"
        assert posts[0].video_views == 3000
        assert posts[0].reach == 2500
        assert posts[0].saves == 35
        assert posts[0].shares == 20
        assert posts[1].reach is None
        assert posts[1].views is None
        assert posts[1].saves is None


@pytest.mark.asyncio
async def test_facebook_connector_insights_and_deprecated_fallback():
    connector = MetaConnector(PlatformType.FACEBOOK)

    async def fake_request(self, method, url, **kwargs):
        params = kwargs.get("params") or {}
        if url.endswith("/fb_1") and "followers_count" in params.get("fields", ""):
            return _json_response(200, {"id": "fb_1", "name": "Our Co Page", "followers_count": 3200})
        if url.endswith("/fb_1/insights"):
            return _json_response(
                200,
                {
                    "data": [
                        {"name": "page_total_media_view_unique", "values": [{"value": 4100}]},
                        {"name": "page_media_view", "values": [{"value": 5200}]},
                        {"name": "page_post_engagements", "values": [{"value": 310}]},
                    ]
                },
            )
        if url.endswith("/fb_1/posts"):
            return _json_response(
                200,
                {
                    "data": [
                        {
                            "id": "fb_p1",
                            "message": "Video update",
                            "created_time": "2026-11-25T12:00:00+00:00",
                            "reactions": {"summary": {"total_count": 80}},
                            "comments": {"summary": {"total_count": 10}},
                            "shares": {"count": 5},
                            "attachments": {"data": [{"media_type": "video"}]},
                        }
                    ]
                },
            )
        if url.endswith("/fb_p1/insights"):
            return _json_response(
                200,
                {
                    "data": [
                        {"name": "post_total_media_view_unique", "values": [{"value": 1500}]},
                        {"name": "post_media_view", "values": [{"value": 2100}]},
                        {"name": "post_video_views", "values": [{"value": 1900}]},
                    ]
                },
            )
        raise AssertionError(f"Unexpected URL: {url}")

    with patch.object(httpx.AsyncClient, "request", new=fake_request):
        snap = await connector.fetch_daily_snapshot("fb_1", "tok")
        assert snap.followers_count == 3200
        assert snap.reach == 4100
        assert snap.views == 5200
        assert snap.engagements == 310

        posts = await connector.fetch_posts("fb_1", "tok", limit=10)
        assert len(posts) == 1
        assert posts[0].media_type == "video"
        assert posts[0].reach == 1500
        assert posts[0].video_views == 1900
        assert posts[0].likes == 80


@pytest.mark.asyncio
async def test_ga4_connector_compatible_reports_and_pagination():
    connector = GA4Connector()

    async def fake_request(self, method, url, **kwargs):
        body = kwargs.get("json") or {}
        dims = [d["name"] for d in body.get("dimensions", [])]
        offset = body.get("offset", 0)

        if dims == ["date"]:
            if offset == 0:
                return _json_response(
                    200,
                    {
                        "rowCount": 2,
                        "rows": [
                            {
                                "dimensionValues": [{"value": "20261124"}],
                                "metricValues": [{"value": v} for v in ["100", "110", "70", "130", "91", "0.7", "260", "120", "0.3", "5"]],
                            }
                        ],
                    },
                )
            return _json_response(
                200,
                {
                    "rowCount": 2,
                    "rows": [
                        {
                            "dimensionValues": [{"value": "20261125"}],
                            "metricValues": [{"value": v} for v in ["120", "135", "80", "150", "105", "0.7", "300", "140", "0.28", "7"]],
                        }
                    ],
                },
            )

        if dims == ["date", "sessionSource", "sessionMedium", "sessionDefaultChannelGroup"]:
            return _json_response(
                200,
                {
                    "rowCount": 1,
                    "rows": [
                        {
                            "dimensionValues": [
                                {"value": "20261125"},
                                {"value": "google"},
                                {"value": "organic"},
                                {"value": "Organic Search"},
                            ],
                            "metricValues": [{"value": "80"}, {"value": "95"}, {"value": "70"}, {"value": "0.7368"}],
                        }
                    ],
                },
            )

        if dims == ["date", "landingPage"]:
            return _json_response(
                200,
                {
                    "rowCount": 1,
                    "rows": [
                        {
                            "dimensionValues": [{"value": "20261125"}, {"value": "/pricing"}],
                            "metricValues": [{"value": "190"}, {"value": "90"}, {"value": "75"}, {"value": "0.75"}],
                        }
                    ],
                },
            )
        raise AssertionError(f"Unexpected dims: {dims}")

    with patch.object(httpx.AsyncClient, "request", new=fake_request):
        daily = await connector.fetch_daily_metrics("properties/12345", "tok", days=7)
        assert len(daily) == 2
        assert daily[0].active_users == 100
        assert daily[1].engaged_sessions == 105
        assert daily[1].engagement_rate == 70.0

        traffic = await connector.fetch_traffic_breakdowns("12345", "tok", days=7)
        assert len(traffic) == 1
        assert traffic[0].dimension_meta["channel_group"] == "Organic Search"

        pages = await connector.fetch_landing_page_breakdowns("12345", "tok", days=7)
        assert len(pages) == 1
        assert pages[0].dimension_key == "/pricing"
        assert pages[0].page_views == 190


@pytest.mark.asyncio
async def test_linkedin_connector_and_permission_denied():
    connector = LinkedInConnector()

    async def fake_request(self, method, url, **kwargs):
        if "/networkSizes/" in url:
            return _json_response(200, {"firstDegreeSize": 8900})
        if "/organizationalEntityFollowerStatistics" in url:
            return _json_response(200, {"elements": [{"followerGains": {"organicFollowerGain": 24, "paidFollowerGain": 6}}]})
        if "/organizationPageStatistics" in url:
            return _json_response(
                200,
                {"elements": [{"totalPageStatistics": {"views": {"allPageViews": {"pageViews": 450, "uniquePageViews": 310}}}}]},
            )
        if url.endswith("/posts"):
            return _json_response(
                200,
                {
                    "elements": [
                        {
                            "id": "urn:li:share:101",
                            "commentary": "Hiring engineers! #careers",
                            "publishedAt": 1764060000000,
                            "content": {},
                        }
                    ]
                },
            )
        if "/organizationalEntityShareStatistics" in url:
            return _json_response(
                200,
                {
                    "elements": [
                        {
                            "share": "urn:li:share:101",
                            "totalShareStatistics": {
                                "impressionCount": 4200,
                                "likeCount": 140,
                                "commentCount": 18,
                                "shareCount": 12,
                            },
                        }
                    ]
                },
            )
        raise AssertionError(f"Unexpected LinkedIn URL: {url}")

    with patch.object(httpx.AsyncClient, "request", new=fake_request):
        snap = await connector.fetch_daily_snapshot("123456", "tok")
        assert snap.followers_count == 8900
        assert snap.followers_gained == 30
        assert snap.page_views == 450
        assert snap.page_visitors == 310

        posts = await connector.fetch_posts("123456", "tok", limit=10)
        assert len(posts) == 1
        assert posts[0].impressions == 4200
        assert posts[0].reach is None
        assert posts[0].reposts == 12
        assert posts[0].video_views is None

    async def denied_request(self, method, url, **kwargs):
        return _json_response(403, {"message": "Not enough permissions to access organizationalEntityFollowerStatistics"})

    with patch.object(httpx.AsyncClient, "request", new=denied_request), pytest.raises(PermissionDeniedError):
        await connector.fetch_daily_snapshot("123456", "tok")


@pytest.mark.asyncio
async def test_sync_rate_limit_retry_token_expiry_and_duplicate_prevention(
    client: AsyncClient, db_session: AsyncSession
):
    tokens = await _register_company(client)
    wid = UUID(tokens["workspace_id"])

    ig_acc = ConnectedAccount(
        workspace_id=wid,
        platform=PlatformType.INSTAGRAM,
        external_account_id="ig_live",
        display_name="Company IG",
        encrypted_access_token=encrypt_secret("good-token"),
    )
    li_acc = ConnectedAccount(
        workspace_id=wid,
        platform=PlatformType.LINKEDIN,
        external_account_id="999",
        display_name="Company LI",
        encrypted_access_token=encrypt_secret("expired-token"),
    )
    db_session.add_all([ig_acc, li_acc])
    await db_session.flush()

    # Seed yesterday's IG snapshot so followers_gained is derived accurately
    yesterday = date.today() - timedelta(days=1)
    db_session.add(
        AccountDailySnapshot(
            workspace_id=wid,
            account_id=ig_acc.id,
            platform=PlatformType.INSTAGRAM,
            snapshot_date=yesterday,
            followers_count=1000,
        )
    )
    await db_session.commit()

    attempts = {"count": 0}

    async def fake_request(self, method, url, **kwargs):
        # Simulate 429 rate limit once on IG, then success; 401 expired on LinkedIn
        if "linkedin.com" in url:
            return _json_response(401, {"message": "Expired token"}, url=url)
        if url.endswith("/ig_live") and "followers_count" in (kwargs.get("params") or {}).get("fields", ""):
            attempts["count"] += 1
            if attempts["count"] == 1:
                return _json_response(429, {"error": "rate limit"}, url=url)
            return _json_response(200, {"id": "ig_live", "followers_count": 1035}, url=url)
        if url.endswith("/ig_live/insights"):
            return _json_response(200, {"data": [{"name": "reach", "values": [{"value": 900}]}]}, url=url)
        if url.endswith("/ig_live/media"):
            return _json_response(
                200,
                {
                    "data": [
                        {
                            "id": "post_dup",
                            "caption": "Hello",
                            "media_type": "IMAGE",
                            "timestamp": datetime.now(UTC).isoformat(),
                            "like_count": 50,
                            "comments_count": 5,
                        }
                    ]
                },
                url=url,
            )
        if url.endswith("/post_dup/insights"):
            return _json_response(
                200,
                {"data": [{"name": "reach", "values": [{"value": 500}]}, {"name": "shares", "values": [{"value": 5}]}]},
                url=url,
            )
        return _json_response(200, {"data": []}, url=url)

    with patch.object(httpx.AsyncClient, "request", new=fake_request), patch("asyncio.sleep", new=AsyncMock()):
        ig_acc_id = ig_acc.id
        job_ig = await sync_service.sync_connected_account(db_session, ig_acc)
        assert job_ig.status == SyncStatus.SUCCESS
        # Sync a second time -> must upsert, not duplicate SocialPost or AccountDailySnapshot
        job_ig_2 = await sync_service.sync_connected_account(db_session, ig_acc)
        assert job_ig_2.status == SyncStatus.SUCCESS

        job_li = await sync_service.sync_connected_account(db_session, li_acc)
        assert job_li.status == SyncStatus.FAILED
        assert li_acc.status == AccountStatus.EXPIRED

    post_count = (
        await db_session.execute(select(func.count(SocialPost.id)).where(SocialPost.account_id == ig_acc_id))
    ).scalar_one()
    assert post_count == 1

    today_snap = (
        await db_session.execute(
            select(AccountDailySnapshot).where(
                AccountDailySnapshot.account_id == ig_acc_id,
                AccountDailySnapshot.snapshot_date == date.today(),
            )
        )
    ).scalar_one()
    assert today_snap.followers_gained == 35


@pytest.mark.asyncio
async def test_analytics_engine_accuracy_growth_and_ga4_breakdowns(
    client: AsyncClient, db_session: AsyncSession
):
    tokens = await _register_company(client)
    wid = UUID(tokens["workspace_id"])
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    ig_acc = ConnectedAccount(
        workspace_id=wid,
        platform=PlatformType.INSTAGRAM,
        external_account_id="ig_a",
        display_name="IG",
        encrypted_access_token=encrypt_secret("t"),
    )
    li_acc = ConnectedAccount(
        workspace_id=wid,
        platform=PlatformType.LINKEDIN,
        external_account_id="li_a",
        display_name="LI",
        encrypted_access_token=encrypt_secret("t"),
    )
    ga_acc = ConnectedAccount(
        workspace_id=wid,
        platform=PlatformType.GA4,
        external_account_id="ga_a",
        display_name="GA4",
        encrypted_access_token=encrypt_secret("t"),
    )
    db_session.add_all([ig_acc, li_acc, ga_acc])
    await db_session.flush()

    today = date.today()
    db_session.add_all(
        [
            AccountDailySnapshot(
                workspace_id=wid,
                account_id=ig_acc.id,
                platform=PlatformType.INSTAGRAM,
                snapshot_date=today - timedelta(days=7),
                followers_count=1000,
            ),
            AccountDailySnapshot(
                workspace_id=wid,
                account_id=ig_acc.id,
                platform=PlatformType.INSTAGRAM,
                snapshot_date=today,
                followers_count=1120,
            ),
        ]
    )

    now = datetime.now(UTC)
    # IG uses reach, LI uses impressions (kept separate!)
    db_session.add_all(
        [
            SocialPost(
                workspace_id=wid,
                account_id=ig_acc.id,
                platform=PlatformType.INSTAGRAM,
                external_post_id="ig1",
                published_at=now - timedelta(days=2),
                media_type="reel",
                caption="Reel 1",
                likes=80,
                comments=10,
                shares=10,
                reach=1000,
                views=1400,
                engagement_rate=10.0,
                ai_topic="product_launch",
            ),
            SocialPost(
                workspace_id=wid,
                account_id=ig_acc.id,
                platform=PlatformType.INSTAGRAM,
                external_post_id="ig2",
                published_at=now - timedelta(days=1),
                media_type="reel",
                caption="Reel 2",
                likes=150,
                comments=30,
                shares=20,
                reach=2000,
                views=2800,
                engagement_rate=10.0,
                ai_topic="educational",
            ),
            SocialPost(
                workspace_id=wid,
                account_id=li_acc.id,
                platform=PlatformType.LINKEDIN,
                external_post_id="li1",
                published_at=now - timedelta(days=1),
                media_type="post",
                caption="LI Post",
                likes=40,
                comments=5,
                shares=5,
                reposts=5,
                impressions=1000,
                engagement_rate=5.0,
                ai_topic="product_launch",
            ),
        ]
    )

    db_session.add(
        GA4Breakdown(
            workspace_id=wid,
            account_id=ga_acc.id,
            metric_date=today,
            breakdown_type="traffic_source",
            dimension_key="Organic Search::google/organic",
            dimension_meta={"channel_group": "Organic Search", "source": "google", "medium": "organic", "source_medium": "google / organic"},
            active_users=80,
            sessions=100,
            engaged_sessions=75,
        )
    )
    await db_session.commit()

    overview = (await client.get("/api/v1/analytics/overview", headers=headers)).json()
    # Aggregate ER across (100 + 200 + 50) / (1000 + 2000 + 1000) * 100 = 8.75%
    assert overview["avg_engagement_rate"] == 8.75
    assert overview["total_reach"] == 3000
    assert overview["total_impressions"] == 1000

    growth = (await client.get("/api/v1/analytics/growth?granularity=monthly&platform=instagram", headers=headers)).json()
    assert growth["series"][-1]["followers_gained"] == 120

    content = (await client.get("/api/v1/analytics/content?group_by=ai_topic", headers=headers)).json()
    assert len(content["groups"]) == 2

    web = (await client.get("/api/v1/analytics/website?granularity=weekly", headers=headers)).json()
    assert web["channels"][0]["channel"] == "Organic Search"
    assert web["channels"][0]["engagement_rate"] == 75.0


@pytest.mark.asyncio
async def test_excel_size_limit_duplicate_columns_nan_and_date_filter(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    tokens = await _register_company(client)
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    # 1. Duplicate column detection
    dup_csv = b"Month,Revenue,Revenue\n2026-10-01,100,200\n"
    dup_resp = await client.post(
        "/api/v1/excel/upload",
        headers=headers,
        files={"file": ("dup.csv", dup_csv, "text/csv")},
        data={"name": "Dup", "category": "custom"},
    )
    assert dup_resp.status_code == 400
    assert "Duplicate column" in dup_resp.json()["detail"]

    # 2. Size limit check
    monkeypatch.setenv("MAX_EXCEL_UPLOAD_MB", "1")
    from app.core.config import get_settings

    get_settings.cache_clear()
    too_big = b"a,b\n" + (b"x,1\n" * 300_000)
    big_resp = await client.post(
        "/api/v1/excel/upload",
        headers=headers,
        files={"file": ("big.csv", too_big, "text/csv")},
        data={"name": "Big", "category": "custom"},
    )
    assert big_resp.status_code == 413

    # 3. NaN handling + date range filtering
    clean_csv = (
        b"Date,Team,Spend\n"
        b"2026-10-05,Ads,1000\n"
        b"2026-11-10,Ads,2500\n"
        b"2026-11-15,PR,\n"
    )
    up = await client.post(
        "/api/v1/excel/upload",
        headers=headers,
        files={"file": ("spend.csv", clean_csv, "text/csv")},
        data={"name": "Spend", "category": "marketing"},
    )
    assert up.status_code == 201
    dataset_id = up.json()["id"]

    filtered = await client.post(
        f"/api/v1/excel/datasets/{dataset_id}/query",
        headers=headers,
        json={
            "group_by": "Team",
            "metric_column": "Spend",
            "aggregation": "sum",
            "start_date": "2026-11-01",
            "end_date": "2026-11-30",
        },
    )
    assert filtered.status_code == 200
    rows = filtered.json()["rows"]
    assert rows[0] == {"Team": "Ads", "Spend": 2500.0}
    assert rows[1] == {"Team": "PR", "Spend": None}


def test_alembic_phase2_migration_sql_compiles(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
):
    from app.core.config import get_settings

    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/ai_analytics")
    get_settings.cache_clear()

    alembic_cfg = Config("alembic.ini")
    command.upgrade(alembic_cfg, "head", sql=True)
    sql_out = capsys.readouterr().out
    assert "CREATE TABLE ga4_breakdowns" in sql_out
    assert "ALTER TABLE social_posts ADD COLUMN impressions INTEGER" in sql_out
