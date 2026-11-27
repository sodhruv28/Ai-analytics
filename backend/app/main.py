from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import accounts, analytics, auth, chat, excel, workspaces
from app.core.config import get_settings
from app.workers.scheduler import start_scheduler, stop_scheduler

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.ENABLE_SCHEDULER:
        start_scheduler()
    try:
        yield
    finally:
        stop_scheduler()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok", "service": settings.APP_NAME, "environment": settings.ENVIRONMENT}


api_v1 = APIRouter(prefix=settings.API_V1_PREFIX)
api_v1.include_router(auth.router)
api_v1.include_router(workspaces.router)
api_v1.include_router(accounts.router)
api_v1.include_router(analytics.router)
api_v1.include_router(excel.router)
api_v1.include_router(chat.router)

app.include_router(api_v1)
