import os
from datetime import UTC, date, datetime
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import create_access_token, hash_password
from app.db.session import get_db
from app.main import app
from app.models.analytics import ConnectedAccount, GA4Breakdown, PlatformType, SocialPost
from app.models.workspace import User, Workspace, WorkspaceMember, WorkspaceRole, WorkspaceType

PG_URL = os.getenv(
    "TEST_POSTGRES_URL",
    "postgresql+psycopg://postgres:postgres@localhost:5433/ai_analytics",
)


@pytest.mark.asyncio
async def test_live_postgresql_end_to_end_and_cross_workspace_isolation(monkeypatch: pytest.MonkeyPatch):
    """Runs against the real Docker PostgreSQL database (JSONB, ENUMs, constraints, isolation)."""
    monkeypatch.setenv("DATABASE_URL", PG_URL)
    get_settings.cache_clear()

    engine = create_async_engine(PG_URL, pool_pre_ping=True)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    created_ws_ids = []
    created_user_ids = []

    try:
        async with session_factory() as db:
            uid_a = uuid4()
            uid_b = uuid4()
            ws_a = Workspace(name="PG Test Co A", slug=f"pg-a-{uid_a.hex[:8]}", workspace_type=WorkspaceType.COMPANY)
            ws_b = Workspace(name="PG Test Co B", slug=f"pg-b-{uid_b.hex[:8]}", workspace_type=WorkspaceType.COMPANY)
            user_a = User(id=uid_a, email=f"pga-{uid_a.hex[:6]}@test.local", full_name="PG A", password_hash=hash_password("Pass1234!"))
            user_b = User(id=uid_b, email=f"pgb-{uid_b.hex[:6]}@test.local", full_name="PG B", password_hash=hash_password("Pass1234!"))
            db.add_all([ws_a, ws_b, user_a, user_b])
            await db.flush()
            created_ws_ids.extend([ws_a.id, ws_b.id])
            created_user_ids.extend([user_a.id, user_b.id])

            db.add_all(
                [
                    WorkspaceMember(workspace_id=ws_a.id, user_id=user_a.id, role=WorkspaceRole.ADMIN),
                    WorkspaceMember(workspace_id=ws_b.id, user_id=user_b.id, role=WorkspaceRole.ADMIN),
                ]
            )
            acc_a = ConnectedAccount(
                workspace_id=ws_a.id,
                platform=PlatformType.INSTAGRAM,
                external_account_id=f"pg_ig_{uid_a.hex[:6]}",
                display_name="PG IG A",
            )
            db.add(acc_a)
            await db.flush()

            db.add(
                SocialPost(
                    workspace_id=ws_a.id,
                    account_id=acc_a.id,
                    platform=PlatformType.INSTAGRAM,
                    external_post_id="pg_post_1",
                    published_at=datetime.now(UTC),
                    media_type="reel",
                    caption="Postgres JSONB & ENUM test #pg",
                    hashtags=["#pg"],
                    likes=100,
                    comments=10,
                    reach=1000,
                    views=1200,
                    engagement_rate=11.0,
                )
            )
            db.add(
                GA4Breakdown(
                    workspace_id=ws_a.id,
                    account_id=acc_a.id,
                    metric_date=date.today(),
                    breakdown_type="traffic_source",
                    dimension_key="Organic Search::google/organic",
                    dimension_meta={"channel_group": "Organic Search"},
                    sessions=50,
                    engaged_sessions=40,
                )
            )
            await db.commit()

            async def _override_db():
                async with session_factory() as s:
                    yield s

            app.dependency_overrides[get_db] = _override_db
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as client:
                token_a = create_access_token(user_a.id, ws_a.id)
                token_b = create_access_token(user_b.id, ws_b.id)

                # Workspace A sees its data
                ov_a = await client.get("/api/v1/analytics/overview", headers={"Authorization": f"Bearer {token_a}"})
                assert ov_a.status_code == 200
                assert ov_a.json()["total_posts"] == 1
                assert ov_a.json()["total_reach"] == 1000

                # Workspace B cannot switch to Workspace A via X-Workspace-ID
                cross_hdr = await client.get(
                    "/api/v1/analytics/overview",
                    headers={"Authorization": f"Bearer {token_b}", "X-Workspace-ID": str(ws_a.id)},
                )
                assert cross_hdr.status_code == 403

                # Workspace B sees empty overview
                ov_b = await client.get("/api/v1/analytics/overview", headers={"Authorization": f"Bearer {token_b}"})
                assert ov_b.status_code == 200
                assert ov_b.json()["total_posts"] == 0

                # Verify Excel upload & JSONB query on live Postgres
                csv_resp = await client.post(
                    "/api/v1/excel/upload",
                    headers={"Authorization": f"Bearer {token_a}"},
                    files={"file": ("pg_test.csv", b"Date,Team,Spend\n2026-11-01,Ads,500\n", "text/csv")},
                    data={"name": "PG Excel", "category": "custom"},
                )
                assert csv_resp.status_code == 201
                ds_id = csv_resp.json()["id"]

                # Workspace B cannot query Workspace A's dataset
                cross_ds = await client.post(
                    f"/api/v1/excel/datasets/{ds_id}/query",
                    headers={"Authorization": f"Bearer {token_b}"},
                    json={"group_by": "Team", "metric_column": "Spend"},
                )
                assert cross_ds.status_code == 400
    finally:
        app.dependency_overrides.clear()
        async with session_factory() as cleanup_db:
            if created_ws_ids:
                await cleanup_db.execute(delete(Workspace).where(Workspace.id.in_(created_ws_ids)))
            if created_user_ids:
                await cleanup_db.execute(delete(User).where(User.id.in_(created_user_ids)))
            await cleanup_db.commit()
        await engine.dispose()
