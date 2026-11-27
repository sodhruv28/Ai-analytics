from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from alembic.config import Config
from cryptography.fernet import Fernet
from google.genai import errors as genai_errors
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from alembic import command
from app.core.config import Settings
from app.models.workspace import User, Workspace
from app.services import ai_service, content_analyzer


async def _bootstrap_company(client: AsyncClient, email: str = "admin@company.com") -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": "Company Admin",
            "password": "StrongPassword123!",
            "workspace_name": "Our Company",
            "workspace_type": "company",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_public_registration_restricted_and_admin_add_member(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("ALLOW_PUBLIC_REGISTRATION", "false")

    # First user bootstrap succeeds
    tokens = await _bootstrap_company(client)
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    # Second public registration is blocked
    blocked = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "outsider@evil.com",
            "full_name": "Outsider",
            "password": "StrongPassword123!",
            "workspace_name": "Outsider Co",
        },
    )
    assert blocked.status_code == 403

    # Admin can add internal team member
    added = await client.post(
        "/api/v1/workspaces/members",
        headers=headers,
        json={
            "email": "analyst@company.com",
            "full_name": "Company Analyst",
            "password": "StrongPassword123!",
            "role": "executive",
        },
    )
    assert added.status_code == 201
    assert added.json()["role"] == "executive"

    # Added member can log in
    member_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "analyst@company.com", "password": "StrongPassword123!"},
    )
    assert member_login.status_code == 200


@pytest.mark.asyncio
async def test_inactive_user_and_workspace_blocked(client: AsyncClient, db_session: AsyncSession):
    tokens = await _bootstrap_company(client)
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    user = (await db_session.execute(select(User).where(User.email == "admin@company.com"))).scalar_one()
    user.is_active = False
    await db_session.commit()

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@company.com", "password": "StrongPassword123!"},
    )
    assert login_resp.status_code == 403

    refresh_resp = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refresh_resp.status_code == 401

    me_resp = await client.get("/api/v1/auth/me", headers=headers)
    assert me_resp.status_code == 401

    # Re-enable user, deactivate workspace
    user.is_active = True
    workspace = (await db_session.execute(select(Workspace))).scalar_one()
    workspace.is_active = False
    await db_session.commit()

    ws_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@company.com", "password": "StrongPassword123!"},
    )
    assert ws_login.status_code == 403


@pytest.mark.asyncio
async def test_invalid_x_workspace_id_returns_400(client: AsyncClient):
    tokens = await _bootstrap_company(client)
    resp = await client.get(
        "/api/v1/auth/me",
        headers={
            "Authorization": f"Bearer {tokens['access_token']}",
            "X-Workspace-ID": "not-a-valid-uuid",
        },
    )
    assert resp.status_code == 400
    assert "Invalid X-Workspace-ID" in resp.json()["detail"]


def test_settings_rejects_dev_secrets_in_production():
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production")

    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="development", ENCRYPTION_KEY="not-a-fernet-key")

    valid = Settings(
        ENVIRONMENT="production",
        SECRET_KEY="a" * 40,
        ENCRYPTION_KEY=Fernet.generate_key().decode(),
    )
    assert valid.ENVIRONMENT == "production"


@pytest.mark.asyncio
async def test_chat_history_passed_and_tool_errors_handled(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    tokens = await _bootstrap_company(client)
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    captured_histories: list[list[dict[str, str]] | None] = []

    class RecordingProvider(ai_service.LLMProvider):
        async def generate_grounded_answer(self, question, tool_executor, history=None):
            captured_histories.append(history)
            # Also confirm bad tool parameters return error dict instead of raising 500
            bad = await tool_executor.execute("get_overview_kpis", {"start_date": "bad-date"})
            assert "error" in bad
            return {
                "answer": f"Answered: {question}",
                "tool_calls": tool_executor.executed_calls,
                "chart_spec": None,
            }

    monkeypatch.setattr(ai_service, "get_llm_provider", lambda: RecordingProvider())
    from app.api.v1 import chat as chat_router

    monkeypatch.setattr(chat_router, "get_llm_provider", lambda: RecordingProvider())

    first = await client.post(
        "/api/v1/chat/ask",
        headers=headers,
        json={"question": "How did Instagram perform?"},
    )
    assert first.status_code == 200
    session_id = first.json()["session_id"]
    assert captured_histories[0] == []

    second = await client.post(
        "/api/v1/chat/ask",
        headers=headers,
        json={"session_id": session_id, "question": "Compare with last month"},
    )
    assert second.status_code == 200
    assert len(captured_histories[1]) == 2
    assert captured_histories[1][0] == {"role": "user", "content": "How did Instagram perform?"}
    assert captured_histories[1][1] == {"role": "assistant", "content": "Answered: How did Instagram perform?"}


@pytest.mark.asyncio
async def test_content_analyzer_and_gemini_provider_survive_api_errors(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("GEMINI_API_KEY", "dummy-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.8-flash")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "gemini-flash-lite-latest")

    err = genai_errors.ServerError(
        503,
        {"error": {"code": 503, "message": "Overloaded", "status": "UNAVAILABLE"}},
        None,
    )
    mock_generate = AsyncMock(side_effect=err)
    fake_client = SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=mock_generate)))

    with patch("google.genai.Client", return_value=fake_client):
        tags = await content_analyzer.analyze_post_content("New product launch today!", "reel")
        assert tags["ai_topic"] == "product_launch"

        provider = ai_service.GeminiProvider("dummy-key", "gemini-3.8-flash", fallback_model="gemini-flash-lite-latest")
        from uuid import uuid4

        executor = ai_service.WorkspaceToolExecutor(db_session, uuid4())
        result = await provider.generate_grounded_answer("Give me overview", executor, history=[])
        assert "temporarily unavailable" in result["answer"]


def test_alembic_postgresql_ddl_creates_enums_once_and_drops_on_downgrade(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
):
    from app.core.config import get_settings

    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/ai_analytics")
    get_settings.cache_clear()

    alembic_cfg = Config("alembic.ini")
    command.upgrade(alembic_cfg, "head", sql=True)
    upgrade_sql = capsys.readouterr().out

    assert upgrade_sql.count("CREATE TYPE platform_type AS ENUM") == 1
    assert "CREATE TABLE social_posts" in upgrade_sql

    command.downgrade(alembic_cfg, "head:base", sql=True)
    downgrade_sql = capsys.readouterr().out
    assert "DROP TYPE platform_type" in downgrade_sql
