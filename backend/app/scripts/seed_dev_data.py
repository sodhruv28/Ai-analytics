"""Development-only sample data seeder for testing the dashboard and AI chatbot.

Usage:
  cd backend
  .\\.venv\\Scripts\\python.exe -m app.scripts.seed_dev_data
  .\\.venv\\Scripts\\python.exe -m app.scripts.seed_dev_data --reset
"""

import argparse
import asyncio
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, select

import app  # noqa: F401 — ensures WindowsSelectorEventLoopPolicy
from app.connectors.normalizer import compute_engagement_rate, extract_hashtags
from app.core.config import get_settings
from app.core.security import encrypt_secret, hash_password
from app.db.session import AsyncSessionLocal
from app.models.analytics import (
    AccountDailySnapshot,
    AccountStatus,
    ConnectedAccount,
    GA4Breakdown,
    GA4DailyMetric,
    PlatformType,
    SocialPost,
)
from app.models.excel import ExcelDataset
from app.models.workspace import User, Workspace, WorkspaceMember, WorkspaceRole, WorkspaceType
from app.services import analytics_engine, excel_service

DEMO_EMAIL = "admin@company.com"
DEMO_PASSWORD = "AdminPassword123!"
DEMO_WORKSPACE_SLUG = "our-company-dev"


async def seed_database(
    reset: bool = False,
    into_existing: bool = False,
    force: bool = False,
) -> None:
    settings = get_settings()
    if not force and settings.ENVIRONMENT.lower() not in ("development", "dev", "local"):
        raise RuntimeError("seed_dev_data is restricted to development/local environments (pass --force to override).")

    async with AsyncSessionLocal() as db:
        if into_existing:
            workspace = (
                await db.execute(
                    select(Workspace)
                    .where(Workspace.is_active.is_(True))
                    .order_by(Workspace.created_at.asc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if workspace is None:
                raise RuntimeError("No active workspace found. Sign up via First-Time Setup first or omit --into-existing.")

            existing_accounts = (
                await db.execute(
                    select(ConnectedAccount).where(ConnectedAccount.workspace_id == workspace.id)
                )
            ).scalars().all()
            if existing_accounts and not reset:
                print(f"Workspace '{workspace.name}' already has connected accounts. Pass --reset to add/replace sample data.")
                return
            if reset:
                await db.execute(
                    delete(ConnectedAccount).where(
                        ConnectedAccount.workspace_id == workspace.id,
                        ConnectedAccount.external_account_id.in_(
                            [
                                "dev_ig_company",
                                "dev_fb_company",
                                "dev_li_company",
                                "dev_yt_company",
                                "dev_ga4_company",
                            ]
                        ),
                    )
                )
                await db.commit()

            user = (
                await db.execute(
                    select(User)
                    .join(WorkspaceMember, WorkspaceMember.user_id == User.id)
                    .where(WorkspaceMember.workspace_id == workspace.id)
                    .limit(1)
                )
            ).scalar_one_or_none()
            if user is None:
                raise RuntimeError(f"No user membership found for workspace '{workspace.name}'.")
        else:
            existing_ws = (
                await db.execute(select(Workspace).where(Workspace.slug == DEMO_WORKSPACE_SLUG))
            ).scalar_one_or_none()

            if existing_ws is not None:
                if not reset:
                    print(f"Dev workspace '{existing_ws.name}' already seeded. Pass --reset to re-seed.")
                    return
                await db.execute(delete(Workspace).where(Workspace.id == existing_ws.id))
                await db.commit()

            user = (await db.execute(select(User).where(User.email == DEMO_EMAIL))).scalar_one_or_none()
            if user is None:
                user = User(
                    email=DEMO_EMAIL,
                    full_name="Dhruv Solanki",
                    password_hash=hash_password(DEMO_PASSWORD),
                )
                db.add(user)
                await db.flush()

            workspace = Workspace(
                name="Our Company (Dev Sample)",
                slug=DEMO_WORKSPACE_SLUG,
                workspace_type=WorkspaceType.COMPANY,
                settings_json={"seeded_dev_data": True},
            )
            db.add(workspace)
            await db.flush()

            db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=WorkspaceRole.ADMIN))

        now = datetime.now(UTC)
        ig_acc = ConnectedAccount(
            workspace_id=workspace.id,
            platform=PlatformType.INSTAGRAM,
            external_account_id="dev_ig_company",
            display_name="Company Instagram (Sample)",
            encrypted_access_token=encrypt_secret("dev-placeholder-token"),
            status=AccountStatus.CONNECTED,
            last_synced_at=now,
        )
        fb_acc = ConnectedAccount(
            workspace_id=workspace.id,
            platform=PlatformType.FACEBOOK,
            external_account_id="dev_fb_company",
            display_name="Company Facebook Page (Sample)",
            encrypted_access_token=encrypt_secret("dev-placeholder-token"),
            status=AccountStatus.CONNECTED,
            last_synced_at=now,
        )
        li_acc = ConnectedAccount(
            workspace_id=workspace.id,
            platform=PlatformType.LINKEDIN,
            external_account_id="dev_li_company",
            display_name="Company LinkedIn Page (Sample)",
            encrypted_access_token=encrypt_secret("dev-placeholder-token"),
            status=AccountStatus.CONNECTED,
            last_synced_at=now,
        )
        yt_acc = ConnectedAccount(
            workspace_id=workspace.id,
            platform=PlatformType.YOUTUBE,
            external_account_id="dev_yt_company",
            display_name="Company YouTube (Sample)",
            encrypted_access_token=encrypt_secret("dev-placeholder-token"),
            status=AccountStatus.CONNECTED,
            last_synced_at=now,
        )
        ga_acc = ConnectedAccount(
            workspace_id=workspace.id,
            platform=PlatformType.GA4,
            external_account_id="dev_ga4_company",
            display_name="Company Website GA4 (Sample)",
            encrypted_access_token=encrypt_secret("dev-placeholder-token"),
            status=AccountStatus.CONNECTED,
            last_synced_at=now,
        )
        db.add_all([ig_acc, fb_acc, li_acc, yt_acc, ga_acc])
        await db.flush()

        today = date.today()
        ig_base, fb_base, li_base, yt_base = 4200, 2900, 6100, 1850

        for i in range(60, -1, -1):
            snap_date = today - timedelta(days=i)
            day_idx = 60 - i
            ig_gain = 14 + (day_idx % 9)
            fb_gain = 6 + (day_idx % 5)
            li_gain = 19 + (day_idx % 11)
            yt_gain = 11 + (day_idx % 7)
            ig_base += ig_gain
            fb_base += fb_gain
            li_base += li_gain
            yt_base += yt_gain

            db.add_all(
                [
                    AccountDailySnapshot(
                        workspace_id=workspace.id,
                        account_id=ig_acc.id,
                        platform=PlatformType.INSTAGRAM,
                        snapshot_date=snap_date,
                        followers_count=ig_base,
                        followers_gained=ig_gain,
                        reach=1600 + (day_idx * 18) + (400 if day_idx % 7 == 0 else 0),
                        views=2100 + (day_idx * 24),
                        metrics_updated_at=now,
                    ),
                    AccountDailySnapshot(
                        workspace_id=workspace.id,
                        account_id=fb_acc.id,
                        platform=PlatformType.FACEBOOK,
                        snapshot_date=snap_date,
                        followers_count=fb_base,
                        followers_gained=fb_gain,
                        reach=1100 + (day_idx * 12),
                        views=1450 + (day_idx * 15),
                        engagements=75 + (day_idx % 30),
                        metrics_updated_at=now,
                    ),
                    AccountDailySnapshot(
                        workspace_id=workspace.id,
                        account_id=li_acc.id,
                        platform=PlatformType.LINKEDIN,
                        snapshot_date=snap_date,
                        followers_count=li_base,
                        followers_gained=li_gain,
                        impressions=2400 + (day_idx * 22),
                        page_views=210 + (day_idx * 3),
                        page_visitors=145 + (day_idx * 2),
                        metrics_updated_at=now,
                    ),
                    AccountDailySnapshot(
                        workspace_id=workspace.id,
                        account_id=yt_acc.id,
                        platform=PlatformType.YOUTUBE,
                        snapshot_date=snap_date,
                        followers_count=yt_base,
                        followers_gained=yt_gain,
                        views=1950 + (day_idx * 28),
                        metrics_updated_at=now,
                    ),
                ]
            )

            # GA4 daily overview + breakdowns
            sessions = 340 + (day_idx * 4) + (90 if day_idx % 6 == 0 else 0)
            active_users = int(sessions * 0.82)
            engaged = int(sessions * 0.68)
            db.add(
                GA4DailyMetric(
                    workspace_id=workspace.id,
                    account_id=ga_acc.id,
                    metric_date=snap_date,
                    active_users=active_users,
                    total_users=int(active_users * 1.08),
                    new_users=int(active_users * 0.64),
                    sessions=sessions,
                    engaged_sessions=engaged,
                    engagement_rate=round((engaged / sessions) * 100.0, 2),
                    page_views=int(sessions * 2.4),
                    avg_engagement_time_sec=128.5 + (day_idx % 25),
                    bounce_rate=round((1 - engaged / sessions) * 100.0, 2),
                    conversions=8 + (day_idx % 7),
                    metrics_updated_at=now,
                )
            )

            channels = [
                ("Organic Search", "google", "organic", 0.45, 0.74),
                ("Direct", "(direct)", "(none)", 0.25, 0.66),
                ("Organic Social", "instagram", "social", 0.20, 0.62),
                ("Referral", "linkedin.com", "referral", 0.10, 0.71),
            ]
            for ch, src, med, share, er_ratio in channels:
                ch_sess = max(1, int(sessions * share))
                ch_eng = int(ch_sess * er_ratio)
                db.add(
                    GA4Breakdown(
                        workspace_id=workspace.id,
                        account_id=ga_acc.id,
                        metric_date=snap_date,
                        breakdown_type="traffic_source",
                        dimension_key=f"{ch}::{src}/{med}",
                        dimension_meta={
                            "channel_group": ch,
                            "source": src,
                            "medium": med,
                            "source_medium": f"{src} / {med}",
                        },
                        active_users=int(ch_sess * 0.85),
                        sessions=ch_sess,
                        engaged_sessions=ch_eng,
                        engagement_rate=round(er_ratio * 100.0, 2),
                        metrics_updated_at=now,
                    )
                )

            pages = [("/", 0.38), ("/services", 0.27), ("/case-studies", 0.20), ("/contact", 0.15)]
            for pg, share in pages:
                pg_sess = max(1, int(sessions * share))
                db.add(
                    GA4Breakdown(
                        workspace_id=workspace.id,
                        account_id=ga_acc.id,
                        metric_date=snap_date,
                        breakdown_type="landing_page",
                        dimension_key=pg,
                        dimension_meta={"landing_page": pg},
                        page_views=int(pg_sess * 1.9),
                        sessions=pg_sess,
                        active_users=int(pg_sess * 0.84),
                        engagement_rate=69.5,
                        metrics_updated_at=now,
                    )
                )

        # Social Posts across IG, FB, LI (including realistic viral outliers)
        sample_posts = [
            # Instagram
            (ig_acc, PlatformType.INSTAGRAM, "ig_1", 2, "reel", "Behind the scenes of our AI analytics engine launch! #ai #productlaunch", 980, 142, 165, None, 210, 28500, 28500, 21400, None, "product_launch"),
            (ig_acc, PlatformType.INSTAGRAM, "ig_2", 6, "reel", "3 metrics every founder ignores on Instagram #marketing #analytics", 640, 88, 95, None, 190, 16200, 16200, 12800, None, "educational"),
            (ig_acc, PlatformType.INSTAGRAM, "ig_3", 10, "carousel", "How we cut manual reporting time by 80% #casestudy #automation", 210, 24, 32, None, 64, 3400, None, 2700, None, "social_proof"),
            (ig_acc, PlatformType.INSTAGRAM, "ig_4", 15, "image", "Meet our engineering team building smarter dashboards #team #culture", 145, 18, 12, None, 19, 2200, None, 1850, None, "culture_team"),
            (ig_acc, PlatformType.INSTAGRAM, "ig_5", 20, "reel", "Quick tip: track reach vs impressions separately #analytics", 190, 21, 28, None, 55, 3100, 3100, 2500, None, "educational"),
            (ig_acc, PlatformType.INSTAGRAM, "ig_6", 27, "image", "Monthly milestone: 100+ automated reports shipped #milestone", 160, 19, 14, None, 22, 2400, None, 1950, None, "brand_update"),
            # Facebook
            (fb_acc, PlatformType.FACEBOOK, "fb_1", 4, "video", "Product walkthrough: AI Business Intelligence Assistant #demo #ai", 310, 44, 62, None, None, 9800, 8200, 7400, None, "product_launch"),
            (fb_acc, PlatformType.FACEBOOK, "fb_2", 11, "post", "Client success story: automated social & web reporting #casestudy", 120, 16, 22, None, None, 2600, None, 2100, None, "social_proof"),
            (fb_acc, PlatformType.FACEBOOK, "fb_3", 18, "post", "Weekly team update from our Ahmedabad office #culture", 95, 11, 8, None, None, 1900, None, 1550, None, "culture_team"),
            (fb_acc, PlatformType.FACEBOOK, "fb_4", 25, "post", "Why data-driven decisions beat guesswork #analytics", 105, 14, 15, None, None, 2150, None, 1750, None, "educational"),
            # LinkedIn
            (li_acc, PlatformType.LINKEDIN, "li_1", 3, "post", "Why we built a SQL-first AI analytics engine instead of raw LLM prompts #engineering #ai", 480, 67, 54, 54, None, None, None, None, 18900, "educational"),
            (li_acc, PlatformType.LINKEDIN, "li_2", 9, "post", "Introducing our internal AI BI Assistant for instant executive reporting #launch", 240, 31, 24, 24, None, None, None, None, 6200, "product_launch"),
            (li_acc, PlatformType.LINKEDIN, "li_3", 16, "video", "How our team ships reliable FastAPI + PostgreSQL systems #python #fastapi", 195, 22, 18, 18, None, None, 4100, None, 5400, "educational"),
            (li_acc, PlatformType.LINKEDIN, "li_4", 23, "post", "We're hiring Python & React engineers! #hiring #careers", 165, 19, 29, 29, None, None, None, None, 4900, "culture_team"),
            (li_acc, PlatformType.LINKEDIN, "li_5", 31, "post", "Q4 learnings from auditing our company funnel #growth #b2b", 130, 14, 11, 11, None, None, None, None, 3800, "brand_update"),
            # YouTube
            (yt_acc, PlatformType.YOUTUBE, "yt_1", 3, "video", "Full walkthrough: How Founders Key turns cross-channel analytics into strategy #youtube #bi", 540, 62, 48, None, None, 19400, 19400, None, None, "product_launch"),
            (yt_acc, PlatformType.YOUTUBE, "yt_2", 10, "video", "GA4 + Social KPI dashboard setup in 5 minutes #analytics #tutorial", 310, 34, 29, None, None, 8600, 8600, None, None, "educational"),
            (yt_acc, PlatformType.YOUTUBE, "yt_3", 19, "video", "How our marketing team cuts weekly reporting time by 80% #casestudy", 215, 21, 18, None, None, 5200, 5200, None, None, "social_proof"),
            (yt_acc, PlatformType.YOUTUBE, "yt_4", 28, "video", "Inside our engineering culture & product roadmap #culture #team", 145, 16, 12, None, None, 3900, 3900, None, None, "culture_team"),
        ]

        for (
            acc,
            plat,
            ext_id,
            days_ago,
            m_type,
            caption,
            likes,
            comments,
            shares,
            reposts,
            saves,
            views,
            vid_views,
            reach,
            impressions,
            topic,
        ) in sample_posts:
            er = compute_engagement_rate(likes, comments, shares, saves, reach, views, impressions=impressions, reposts=reposts)
            db.add(
                SocialPost(
                    workspace_id=workspace.id,
                    account_id=acc.id,
                    platform=plat,
                    external_post_id=ext_id,
                    published_at=now - timedelta(days=days_ago),
                    media_type=m_type,
                    caption=caption,
                    hashtags=extract_hashtags(caption),
                    likes=likes,
                    comments=comments,
                    shares=shares,
                    reposts=reposts,
                    saves=saves,
                    views=views,
                    video_views=vid_views,
                    reach=reach,
                    impressions=impressions,
                    engagement_rate=er,
                    metrics_updated_at=now,
                    ai_topic=topic,
                    ai_format_style=m_type,
                    ai_sentiment="positive",
                    ai_summary=caption.split("#")[0].strip(),
                )
            )

        await db.flush()
        for acc in (ig_acc, fb_acc, li_acc, yt_acc):
            await analytics_engine.recompute_viral_scores(db, workspace.id, acc.id)
        await db.commit()

        # Sample Excel dataset (skip duplicate if already present on --reset)
        existing_excel = (
            await db.execute(
                select(ExcelDataset).where(
                    ExcelDataset.workspace_id == workspace.id,
                    ExcelDataset.name == "Company Marketing KPIs (Sample)",
                )
            )
        ).scalar_one_or_none()
        if existing_excel is None:
            sample_csv = (
                'Date,Department,Leads,Campaign_Spend,Conversions\n'
                '2026-06-01,Digital Marketing,110,"₹1.2L",18\n'
                '2026-07-01,Digital Marketing,135,"₹1.5L",24\n'
                '2026-08-01,Digital Marketing,160,"₹1.8L",31\n'
                '2026-09-01,Outbound Sales,95,"₹0.9L",22\n'
                '2026-10-01,Digital Marketing,195,"₹2.1L",40\n'
                '2026-11-01,Digital Marketing,220,"₹2.4L",48\n'
            ).encode()
            await excel_service.ingest_spreadsheet(
                db=db,
                workspace_id=workspace.id,
                uploaded_by=user.id,
                filename="company_marketing_kpis_sample.csv",
                content=sample_csv,
                dataset_name="Company Marketing KPIs (Sample)",
                category="company_kpis",
            )

        print(f"Seeded workspace '{workspace.name}' successfully.")
        if not into_existing:
            print(f"Login email: {DEMO_EMAIL} | password: {DEMO_PASSWORD}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed development sample data into PostgreSQL.")
    parser.add_argument("--reset", action="store_true", help="Delete and re-create the dev sample workspace.")
    parser.add_argument(
        "--into-existing",
        action="store_true",
        help="Seed sample accounts, posts, GA4 metrics, and Excel data into the existing workspace.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Allow running even when ENVIRONMENT is not development/local.",
    )
    args = parser.parse_args()
    asyncio.run(
        seed_database(
            reset=args.reset,
            into_existing=args.into_existing,
            force=args.force,
        )
    )


if __name__ == "__main__":
    main()
