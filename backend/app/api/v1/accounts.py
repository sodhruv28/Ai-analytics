from urllib.parse import urlencode
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_admin
from app.core.security import decode_token, encrypt_secret
from app.db.session import get_db
from app.models.analytics import ConnectedAccount
from app.models.workspace import AuditLog
from app.schemas.analytics import ConnectAccountRequest, ConnectedAccountResponse, SyncJobResponse
from app.services import oauth_service
from app.services.sync_service import sync_connected_account

router = APIRouter(prefix="/accounts", tags=["Connected Accounts"])


def _to_response(acc: ConnectedAccount) -> ConnectedAccountResponse:
    return ConnectedAccountResponse(
        id=acc.id,
        workspace_id=acc.workspace_id,
        platform=acc.platform,
        external_account_id=acc.external_account_id,
        display_name=acc.display_name,
        status=acc.status,
        last_synced_at=acc.last_synced_at,
        sync_error=acc.sync_error,
        account_metadata=acc.account_metadata,
    )


@router.get("/oauth/providers")
async def list_oauth_providers(_ctx: AuthContext = Depends(get_auth_context)):
    """Report which OAuth apps (Meta, Google GA4, LinkedIn) are configured on the server."""
    return oauth_service.get_oauth_provider_status()


@router.get("/oauth/{provider}/start")
async def start_oauth_flow(
    provider: str,
    request: Request,
    origin: str | None = Query(default=None),
    ctx: AuthContext = Depends(require_admin),
):
    """Generate a signed OAuth authorization URL for 1-click account connection."""
    try:
        auth_url = oauth_service.build_oauth_start_url(
            provider=provider.lower(),
            user_id=ctx.user.id,
            workspace_id=ctx.workspace.id,
            request_base_url=str(request.base_url),
            requested_origin=origin,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"authorization_url": auth_url}


@router.get("/oauth/{provider}/callback")
async def oauth_callback(
    provider: str,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    error_description: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Handle OAuth redirect callback, store encrypted tokens, and redirect back to Settings UI."""
    fallback_origin = oauth_service.resolve_frontend_origin(None)
    if state:
        try:
            claims = decode_token(state, expected_type="oauth_state")
            fallback_origin = oauth_service.resolve_frontend_origin(claims.get("frontend_origin"))
        except jwt.InvalidTokenError:
            pass

    if error:
        msg = error_description or error
        qs = urlencode({"oauth_error": msg, "oauth_provider": provider.lower()})
        return RedirectResponse(url=f"{fallback_origin}/settings?{qs}", status_code=status.HTTP_302_FOUND)

    if not code or not state:
        qs = urlencode({"oauth_error": "Missing OAuth authorization code or state.", "oauth_provider": provider.lower()})
        return RedirectResponse(url=f"{fallback_origin}/settings?{qs}", status_code=status.HTTP_302_FOUND)

    try:
        frontend_origin, count = await oauth_service.handle_oauth_callback(
            db, provider=provider.lower(), code=code, state=state
        )
        qs = urlencode({"oauth_connected": provider.lower(), "count": str(count)})
        return RedirectResponse(url=f"{frontend_origin}/settings?{qs}", status_code=status.HTTP_302_FOUND)
    except Exception as exc:  # noqa: BLE001 - surface clean redirect error to UI
        qs = urlencode({"oauth_error": str(exc), "oauth_provider": provider.lower()})
        return RedirectResponse(url=f"{fallback_origin}/settings?{qs}", status_code=status.HTTP_302_FOUND)


@router.get("", response_model=list[ConnectedAccountResponse])
async def list_connected_accounts(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(ConnectedAccount).where(ConnectedAccount.workspace_id == ctx.workspace.id)
        )
    ).scalars().all()
    return [_to_response(r) for r in rows]


@router.post("", response_model=ConnectedAccountResponse, status_code=status.HTTP_201_CREATED)
async def connect_account(
    payload: ConnectAccountRequest,
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    existing = (
        await db.execute(
            select(ConnectedAccount).where(
                ConnectedAccount.workspace_id == ctx.workspace.id,
                ConnectedAccount.platform == payload.platform,
                ConnectedAccount.external_account_id == payload.external_account_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Account already connected")

    account = ConnectedAccount(
        workspace_id=ctx.workspace.id,
        platform=payload.platform,
        external_account_id=payload.external_account_id,
        display_name=payload.display_name,
        encrypted_access_token=encrypt_secret(payload.access_token),
        encrypted_refresh_token=encrypt_secret(payload.refresh_token),
        token_expires_at=payload.token_expires_at,
        account_metadata=payload.account_metadata,
    )
    db.add(account)
    await db.flush()

    db.add(
        AuditLog(
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            action="account.connected",
            resource_type="connected_account",
            resource_id=str(account.id),
            details={"platform": payload.platform.value, "display_name": payload.display_name},
        )
    )
    await db.commit()
    await db.refresh(account)
    return _to_response(account)


@router.post("/{account_id}/sync", response_model=SyncJobResponse)
async def trigger_sync(
    account_id: UUID,
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    account = (
        await db.execute(
            select(ConnectedAccount).where(
                ConnectedAccount.id == account_id,
                ConnectedAccount.workspace_id == ctx.workspace.id,
            )
        )
    ).scalar_one_or_none()
    if account is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")

    job = await sync_connected_account(db, account)
    return SyncJobResponse(
        id=job.id,
        account_id=job.account_id,
        status=job.status,
        started_at=job.started_at,
        finished_at=job.finished_at,
        records_synced=job.records_synced,
        error_message=job.error_message,
    )


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect_account(
    account_id: UUID,
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    account = (
        await db.execute(
            select(ConnectedAccount).where(
                ConnectedAccount.id == account_id,
                ConnectedAccount.workspace_id == ctx.workspace.id,
            )
        )
    ).scalar_one_or_none()
    if account is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")

    await db.delete(account)
    await db.commit()
