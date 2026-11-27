from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.db.session import AsyncSessionLocal
from app.services.sync_service import sync_all_active_accounts

scheduler = AsyncIOScheduler()


def start_scheduler() -> None:
    """Start periodic daily sync scheduler if not already running."""
    if not scheduler.running:
        scheduler.add_job(
            sync_all_active_accounts,
            trigger="interval",
            hours=24,
            args=[AsyncSessionLocal],
            id="daily_platform_sync",
            replace_existing=True,
        )
        scheduler.start()


def stop_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)
