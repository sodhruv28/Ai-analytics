from datetime import UTC, date, datetime, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decrypt_secret, encrypt_secret
from app.models.analytics import (
    AccountDailySnapshot,
    ConnectedAccount,
    GA4DailyMetric,
    PlatformType,
    SocialPost,
)
from app.services import analytics_engine


async def _register_user(client: AsyncClient, email: str, workspace_name: str) -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": "Test Admin",
            "password": "StrongPassword123!",
            "workspace_name": workspace_name,
            "workspace_type": "company",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_health_and_auth_flow(client: AsyncClient):
    health = await client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    tokens = await _register_user(client, "founder@company.com", "My Company")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    me = await client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "founder@company.com"
    assert me.json()["workspace_name"] == "My Company"
    assert me.json()["role"] == "admin"

    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "founder@company.com", "password": "StrongPassword123!"},
    )
    assert login.status_code == 200
    assert "access_token" in login.json()

    refreshed = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refreshed.status_code == 200
    assert "access_token" in refreshed.json()


@pytest.mark.asyncio
async def test_workspace_isolation_and_encrypted_tokens(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("ALLOW_PUBLIC_REGISTRATION", "true")
    cipher = encrypt_secret("super-secret-oauth-token")
    assert cipher != "super-secret-oauth-token"
    assert decrypt_secret(cipher) == "super-secret-oauth-token"

    tokens_a = await _register_user(client, "a@companya.com", "Company A")
    tokens_b = await _register_user(client, "b@companyb.com", "Company B")

    headers_a = {"Authorization": f"Bearer {tokens_a['access_token']}"}
    headers_b = {"Authorization": f"Bearer {tokens_b['access_token']}"}

    create_acc = await client.post(
        "/api/v1/accounts",
        headers=headers_a,
        json={
            "platform": "instagram",
            "external_account_id": "ig_12345",
            "display_name": "Company A IG",
            "access_token": "raw-meta-secret-token",
        },
    )
    assert create_acc.status_code == 201

    # Stored token in DB must be encrypted, never plaintext
    db_acc = (await db_session.execute(select(ConnectedAccount))).scalar_one()
    assert db_acc.encrypted_access_token != "raw-meta-secret-token"
    assert decrypt_secret(db_acc.encrypted_access_token) == "raw-meta-secret-token"

    # Company B must NOT see Company A's account
    list_b = await client.get("/api/v1/accounts", headers=headers_b)
    assert list_b.status_code == 200
    assert list_b.json() == []


@pytest.mark.asyncio
async def test_analytics_kpis_viral_outliers_and_chat(client: AsyncClient, db_session: AsyncSession):
    tokens = await _register_user(client, "ops@company.com", "Ops Co")
    wid = UUID(tokens["workspace_id"])
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    acc = ConnectedAccount(
        workspace_id=wid,
        platform=PlatformType.INSTAGRAM,
        external_account_id="ig_999",
        display_name="Ops IG",
        encrypted_access_token=encrypt_secret("tok"),
    )
    db_session.add(acc)
    await db_session.flush()

    today = date.today()
    # Two days of snapshots -> overview should use latest follower count (1250), not sum (2450)
    db_session.add_all(
        [
            AccountDailySnapshot(
                workspace_id=wid,
                account_id=acc.id,
                platform=PlatformType.INSTAGRAM,
                snapshot_date=today - timedelta(days=1),
                followers_count=1200,
            ),
            AccountDailySnapshot(
                workspace_id=wid,
                account_id=acc.id,
                platform=PlatformType.INSTAGRAM,
                snapshot_date=today,
                followers_count=1250,
            ),
        ]
    )

    now = datetime.now(UTC)
    db_session.add_all(
        [
            SocialPost(
                workspace_id=wid,
                account_id=acc.id,
                platform=PlatformType.INSTAGRAM,
                external_post_id="p1",
                published_at=now - timedelta(days=5),
                media_type="image",
                caption="Normal post #update",
                likes=50,
                comments=5,
                views=1000,
                reach=900,
                engagement_rate=6.11,
                ai_topic="brand_update",
            ),
            SocialPost(
                workspace_id=wid,
                account_id=acc.id,
                platform=PlatformType.INSTAGRAM,
                external_post_id="p2",
                published_at=now - timedelta(days=3),
                media_type="image",
                caption="Normal post 2",
                likes=60,
                comments=4,
                views=1000,
                reach=950,
                engagement_rate=6.74,
                ai_topic="brand_update",
            ),
            SocialPost(
                workspace_id=wid,
                account_id=acc.id,
                platform=PlatformType.INSTAGRAM,
                external_post_id="p3",
                published_at=now - timedelta(days=1),
                media_type="reel",
                caption="Product launch reel #launch",
                likes=900,
                comments=120,
                shares=80,
                views=15000,
                reach=12000,
                engagement_rate=9.17,
                ai_topic="product_launch",
            ),
        ]
    )
    db_session.add(
        GA4DailyMetric(
            workspace_id=wid,
            account_id=acc.id,
            metric_date=today,
            sessions=420,
            total_users=350,
            new_users=210,
            page_views=980,
        )
    )
    await db_session.flush()
    await analytics_engine.recompute_viral_scores(db_session, wid, acc.id)
    await db_session.commit()

    overview = await client.get("/api/v1/analytics/overview", headers=headers)
    assert overview.status_code == 200
    body = overview.json()
    assert body["total_followers"] == 1250
    assert body["total_views"] == 17000
    assert body["total_posts"] == 3
    assert body["website_sessions"] == 420
    assert body["best_platform"] == "instagram"

    viral = await client.get("/api/v1/analytics/viral?threshold_multiplier=2.0", headers=headers)
    assert viral.status_code == 200
    assert viral.json()["outlier_count"] == 1
    assert viral.json()["posts"][0]["viral_score"] == 12.63

    chat_resp = await client.post(
        "/api/v1/chat/ask",
        headers=headers,
        json={"question": "Show me overall company performance"},
    )
    assert chat_resp.status_code == 200
    chat_data = chat_resp.json()
    assert "1250 followers" in chat_data["answer"]
    assert chat_data["chart_spec"]["type"] == "bar"


@pytest.mark.asyncio
async def test_excel_upload_currency_parsing_and_query(client: AsyncClient):
    tokens = await _register_user(client, "finance@company.com", "Finance Co")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    csv_bytes = (
        'Month,Department,Revenue,Leads\n'
        'July,Marketing,"₹4.5L",120\n'
        'August,Marketing,"₹5.5L",145\n'
        'August,Sales,"₹2,00,000",80\n'
    ).encode()

    upload = await client.post(
        "/api/v1/excel/upload",
        headers=headers,
        files={"file": ("monthly_kpis.csv", csv_bytes, "text/csv")},
        data={"name": "Monthly KPIs", "category": "finance"},
    )
    assert upload.status_code == 201, upload.text
    dataset = upload.json()
    assert dataset["row_count"] == 3
    assert dataset["summary_stats"]["numeric_sums"]["Revenue"] == 1200000.0
    assert dataset["summary_stats"]["numeric_sums"]["Leads"] == 345.0

    query = await client.post(
        f"/api/v1/excel/datasets/{dataset['id']}/query",
        headers=headers,
        json={"group_by": "Department", "metric_column": "Revenue", "aggregation": "sum"},
    )
    assert query.status_code == 200
    rows = query.json()["rows"]
    assert rows[0]["Department"] == "Marketing"
    assert rows[0]["Revenue"] == 1000000.0


@pytest.mark.asyncio
async def test_oauth_providers_start_and_callback_flow(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    from unittest.mock import AsyncMock, MagicMock, patch
    from urllib.parse import parse_qs, urlparse

    from app.core.config import get_settings

    monkeypatch.setenv("META_APP_ID", "meta-app-123")
    monkeypatch.setenv("META_APP_SECRET", "meta-secret-456")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "google-client-123")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "google-secret-456")
    get_settings.cache_clear()

    tokens = await _register_user(client, "oauth@company.com", "OAuth Co")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    providers_resp = await client.get("/api/v1/accounts/oauth/providers", headers=headers)
    assert providers_resp.status_code == 200
    assert providers_resp.json()["meta"] is True
    assert providers_resp.json()["google"] is True
    assert providers_resp.json()["linkedin"] is False

    start_resp = await client.get(
        "/api/v1/accounts/oauth/meta/start?origin=http://localhost:5173", headers=headers
    )
    assert start_resp.status_code == 200
    auth_url = start_resp.json()["authorization_url"]
    state = parse_qs(urlparse(auth_url).query)["state"][0]

    # Mock Meta token exchange + long-lived exchange + /me/accounts discovery
    def make_resp(status_code: int, payload: dict):
        m = MagicMock()
        m.status_code = status_code
        m.is_success = 200 <= status_code < 300
        m.json.return_value = payload
        m.raise_for_status = MagicMock()
        return m

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.get.side_effect = [
        make_resp(200, {"access_token": "short-tok"}),
        make_resp(200, {"access_token": "long-tok", "expires_in": 5184000}),
        make_resp(
            200,
            {
                "data": [
                    {
                        "id": "fb_page_1",
                        "name": "OAuth Co FB",
                        "access_token": "page-tok-1",
                        "instagram_business_account": {"id": "ig_biz_1", "username": "oauthco"},
                    }
                ]
            },
        ),
    ]

    with patch("app.services.oauth_service.httpx.AsyncClient", return_value=mock_client):
        cb_resp = await client.get(
            f"/api/v1/accounts/oauth/meta/callback?code=authcode123&state={state}",
            follow_redirects=False,
        )

    assert cb_resp.status_code == 302
    assert "oauth_connected=meta" in cb_resp.headers["location"]
    assert "count=2" in cb_resp.headers["location"]

    accounts = (
        await db_session.execute(
            select(ConnectedAccount).where(
                ConnectedAccount.workspace_id == UUID(tokens["workspace_id"])
            )
        )
    ).scalars().all()
    assert len(accounts) == 2
    platforms = {a.platform for a in accounts}
    assert platforms == {PlatformType.FACEBOOK, PlatformType.INSTAGRAM}
    for acc in accounts:
        assert decrypt_secret(acc.encrypted_access_token) == "page-tok-1"

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_chatbot_refuses_off_topic_and_knows_founders_key_scope(db_session: AsyncSession):
    from uuid import uuid4

    from app.services import ai_service

    prompt = ai_service.GeminiProvider.build_system_prompt()
    assert "Founders Key AI Copilot" in prompt
    assert "STRICT PROJECT-ONLY RULE" in prompt
    assert "Excel Hub" in prompt

    executor = ai_service.WorkspaceToolExecutor(db_session, uuid4())
    fallback = ai_service.DeterministicFallbackProvider()

    off_topic = await fallback.generate_grounded_answer("what is earth", executor)
    assert "Founders Key AI Copilot" in off_topic["answer"]
    assert off_topic["tool_calls"] == []

    greeting = await fallback.generate_grounded_answer("hi", executor)
    assert "Founders Key AI Copilot" in greeting["answer"]
    assert greeting["tool_calls"] == []


@pytest.mark.asyncio
async def test_youtube_oauth_callback_and_connector(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    from unittest.mock import AsyncMock, MagicMock, patch
    from urllib.parse import parse_qs, urlparse

    from app.connectors.youtube import YouTubeConnector
    from app.core.config import get_settings

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "google-client-123")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "google-secret-456")
    get_settings.cache_clear()

    tokens = await _register_user(client, "yt@company.com", "YT Co")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    providers_resp = await client.get("/api/v1/accounts/oauth/providers", headers=headers)
    assert providers_resp.status_code == 200
    assert providers_resp.json()["youtube"] is True

    start_resp = await client.get(
        "/api/v1/accounts/oauth/youtube/start?origin=http://localhost:5173", headers=headers
    )
    assert start_resp.status_code == 200
    auth_url = start_resp.json()["authorization_url"]
    assert "youtube.readonly" in auth_url
    state = parse_qs(urlparse(auth_url).query)["state"][0]

    def make_resp(payload: dict):
        m = MagicMock()
        m.status_code = 200
        m.is_success = True
        m.json.return_value = payload
        m.raise_for_status = MagicMock()
        return m

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = make_resp(
        {"access_token": "yt-acc-tok", "refresh_token": "yt-ref-tok", "expires_in": 3600}
    )
    mock_client.get.return_value = make_resp(
        {
            "items": [
                {
                    "id": "UC1234567890",
                    "snippet": {"title": "Company YT", "customUrl": "@companyyt"},
                }
            ]
        }
    )

    with patch("app.services.oauth_service.httpx.AsyncClient", return_value=mock_client):
        cb_resp = await client.get(
            f"/api/v1/accounts/oauth/youtube/callback?code=ytcode&state={state}",
            follow_redirects=False,
        )

    assert cb_resp.status_code == 302
    assert "oauth_connected=youtube" in cb_resp.headers["location"]

    acct = (
        await db_session.execute(
            select(ConnectedAccount).where(
                ConnectedAccount.workspace_id == UUID(tokens["workspace_id"]),
                ConnectedAccount.platform == PlatformType.YOUTUBE,
            )
        )
    ).scalar_one_or_none()
    assert acct is not None
    assert acct.external_account_id == "UC1234567890"
    assert decrypt_secret(acct.encrypted_refresh_token) == "yt-ref-tok"

    # Verify YouTubeConnector snapshot handles hiddenSubscriberCount cleanly
    yt_mock_client = AsyncMock()
    yt_mock_client.__aenter__.return_value = yt_mock_client
    yt_resp = MagicMock()
    yt_resp.status_code = 200
    yt_resp.json.return_value = {
        "items": [{"statistics": {"hiddenSubscriberCount": True, "viewCount": "45000"}}]
    }
    with patch("app.connectors.youtube.request_with_retries", return_value=yt_resp):
        snap = await YouTubeConnector().fetch_daily_snapshot("UC1234567890", "yt-acc-tok")
        assert snap.followers_count is None
        assert snap.views == 45000

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_workspace_branding_update_and_reset(client: AsyncClient):
    tokens = await _register_user(client, "brand@company.com", "Brand Co")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    # Tiny 1x1 PNG base64
    sample_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    patch_resp = await client.patch(
        "/api/v1/workspaces/branding",
        headers=headers,
        json={
            "brand_name": "Acme BI",
            "logo_data_url": sample_png,
            "primary_color": "#0EA5E9",
        },
    )
    assert patch_resp.status_code == 200, patch_resp.text
    assert patch_resp.json()["primary_color"] == "#0EA5E9"
    assert patch_resp.json()["brand_name"] == "Acme BI"

    me_resp = await client.get("/api/v1/auth/me", headers=headers)
    assert me_resp.status_code == 200
    assert me_resp.json()["branding"]["primary_color"] == "#0EA5E9"
    assert me_resp.json()["branding"]["logo_data_url"] == sample_png

    reset_resp = await client.delete("/api/v1/workspaces/branding", headers=headers)
    assert reset_resp.status_code == 200
    assert reset_resp.json()["primary_color"] == "#004B47"
    assert reset_resp.json()["logo_data_url"] is None
