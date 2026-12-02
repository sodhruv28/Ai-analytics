import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

import httpx
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.connectors.linkedin import LinkedInConnector
from app.core.config import get_settings
from app.core.security import create_token, decode_token, decrypt_secret, encrypt_secret
from app.models.analytics import AccountStatus, ConnectedAccount, PlatformType
from app.models.workspace import AuditLog

logger = logging.getLogger(__name__)

VALID_OAUTH_PROVIDERS = ("meta", "google", "youtube", "linkedin")


def get_oauth_provider_status() -> dict[str, bool]:
    """Return which OAuth providers have app credentials configured."""
    settings = get_settings()
    has_google = bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)
    return {
        "meta": bool(settings.META_APP_ID and settings.META_APP_SECRET),
        "google": has_google,
        "youtube": has_google,
        "linkedin": bool(settings.LINKEDIN_CLIENT_ID and settings.LINKEDIN_CLIENT_SECRET),
    }


def resolve_redirect_uri(provider: str, request_base_url: str) -> str:
    """Resolve provider callback URI, adapting localhost defaults to public deployed host."""
    settings = get_settings()
    configured = {
        "meta": settings.META_REDIRECT_URI,
        "google": settings.GOOGLE_REDIRECT_URI,
        "youtube": settings.YOUTUBE_REDIRECT_URI,
        "linkedin": settings.LINKEDIN_REDIRECT_URI,
    }[provider]
    clean_base = request_base_url.rstrip("/")
    is_local_req = "localhost" in clean_base or "127.0.0.1" in clean_base
    if (not configured or ("localhost" in configured and not is_local_req)) and clean_base:
        return f"{clean_base}{settings.API_V1_PREFIX}/accounts/oauth/{provider}/callback"
    return configured


def resolve_frontend_origin(requested_origin: str | None) -> str:
    """Validate redirect origin against allowed CORS origins / FRONTEND_URL."""
    settings = get_settings()
    allowed = [o.rstrip("/") for o in settings.CORS_ORIGINS if o]
    if requested_origin:
        candidate = requested_origin.rstrip("/")
        if candidate in allowed:
            return candidate
    if settings.FRONTEND_URL:
        return settings.FRONTEND_URL.rstrip("/")
    return allowed[0] if allowed else "http://localhost:5173"


def build_oauth_start_url(
    provider: str,
    user_id: UUID,
    workspace_id: UUID,
    request_base_url: str,
    requested_origin: str | None = None,
) -> str:
    """Build signed OAuth authorization URL for Meta, Google GA4, or LinkedIn."""
    if provider not in VALID_OAUTH_PROVIDERS:
        raise ValueError(f"Unsupported OAuth provider: {provider}")

    settings = get_settings()
    status = get_oauth_provider_status()
    if not status[provider]:
        raise ValueError(f"OAuth credentials for '{provider}' are not configured on the server.")

    redirect_uri = resolve_redirect_uri(provider, request_base_url)
    frontend_origin = resolve_frontend_origin(requested_origin)
    state = create_token(
        subject=user_id,
        token_type="oauth_state",
        expires_delta=timedelta(minutes=15),
        extra_claims={
            "wid": str(workspace_id),
            "provider": provider,
            "redirect_uri": redirect_uri,
            "frontend_origin": frontend_origin,
        },
    )

    if provider == "meta":
        params = urlencode(
            {
                "client_id": settings.META_APP_ID,
                "redirect_uri": redirect_uri,
                "state": state,
                "scope": "pages_show_list,pages_read_engagement,instagram_basic,instagram_manage_insights",
                "response_type": "code",
            }
        )
        return f"https://www.facebook.com/{settings.META_GRAPH_VERSION}/dialog/oauth?{params}"

    if provider in ("google", "youtube"):
        scope = (
            "https://www.googleapis.com/auth/youtube.readonly"
            if provider == "youtube"
            else "https://www.googleapis.com/auth/analytics.readonly"
        )
        params = urlencode(
            {
                "client_id": settings.GOOGLE_CLIENT_ID,
                "redirect_uri": redirect_uri,
                "state": state,
                "response_type": "code",
                "scope": scope,
                "access_type": "offline",
                "prompt": "consent",
                "include_granted_scopes": "true",
            }
        )
        return f"https://accounts.google.com/o/oauth2/v2/auth?{params}"

    params = urlencode(
        {
            "response_type": "code",
            "client_id": settings.LINKEDIN_CLIENT_ID,
            "redirect_uri": redirect_uri,
            "state": state,
            "scope": "rw_organization_admin r_organization_social",
        }
    )
    return f"{LinkedInConnector.OAUTH_BASE}/authorization?{params}"


async def _upsert_account(
    db: AsyncSession,
    workspace_id: UUID,
    user_id: UUID,
    platform: PlatformType,
    external_account_id: str,
    display_name: str,
    access_token: str,
    refresh_token: str = "",
    expires_in: int | None = None,
    metadata: dict[str, Any] | None = None,
) -> ConnectedAccount:
    """Create or refresh tokens on an existing connected account for this workspace."""
    expires_at = (
        datetime.now(UTC) + timedelta(seconds=int(expires_in))
        if expires_in
        else None
    )
    existing = (
        await db.execute(
            select(ConnectedAccount).where(
                ConnectedAccount.workspace_id == workspace_id,
                ConnectedAccount.platform == platform,
                ConnectedAccount.external_account_id == external_account_id,
            )
        )
    ).scalar_one_or_none()

    if existing is None:
        account = ConnectedAccount(
            workspace_id=workspace_id,
            platform=platform,
            external_account_id=external_account_id,
            display_name=display_name,
            encrypted_access_token=encrypt_secret(access_token),
            encrypted_refresh_token=encrypt_secret(refresh_token),
            token_expires_at=expires_at,
            status=AccountStatus.CONNECTED,
            account_metadata=metadata or {},
        )
        db.add(account)
        await db.flush()
        action = "account.connected_oauth"
    else:
        account = existing
        account.display_name = display_name
        account.encrypted_access_token = encrypt_secret(access_token)
        if refresh_token:
            account.encrypted_refresh_token = encrypt_secret(refresh_token)
        if expires_at is not None:
            account.token_expires_at = expires_at
        account.status = AccountStatus.CONNECTED
        account.sync_error = None
        if metadata:
            account.account_metadata = {**(account.account_metadata or {}), **metadata}
        action = "account.reconnected_oauth"

    db.add(
        AuditLog(
            workspace_id=workspace_id,
            user_id=user_id,
            action=action,
            resource_type="connected_account",
            resource_id=str(account.id),
            details={"platform": platform.value, "display_name": display_name},
        )
    )
    return account


async def handle_oauth_callback(
    db: AsyncSession,
    provider: str,
    code: str,
    state: str,
) -> tuple[str, int]:
    """
    Validate signed OAuth state, exchange code for tokens, discover accounts,
    save encrypted credentials, and return (frontend_origin, connected_count).
    """
    if provider not in VALID_OAUTH_PROVIDERS:
        raise ValueError(f"Unsupported OAuth provider: {provider}")

    try:
        claims = decode_token(state, expected_type="oauth_state")
    except jwt.InvalidTokenError as exc:
        raise ValueError("OAuth session expired or invalid; please try connecting again.") from exc

    if claims.get("provider") != provider:
        raise ValueError("OAuth provider mismatch.")

    user_id = UUID(claims["sub"])
    workspace_id = UUID(claims["wid"])
    redirect_uri = str(claims["redirect_uri"])
    frontend_origin = resolve_frontend_origin(claims.get("frontend_origin"))
    settings = get_settings()
    connected_count = 0

    async with httpx.AsyncClient(timeout=30.0) as client:
        if provider == "meta":
            token_resp = await client.get(
                f"https://graph.facebook.com/{settings.META_GRAPH_VERSION}/oauth/access_token",
                params={
                    "client_id": settings.META_APP_ID,
                    "client_secret": settings.META_APP_SECRET,
                    "redirect_uri": redirect_uri,
                    "code": code,
                },
            )
            token_resp.raise_for_status()
            short_token = token_resp.json().get("access_token")
            if not short_token:
                raise ValueError("Meta OAuth did not return an access token.")

            # Upgrade to 60-day long-lived user token when possible.
            long_token = short_token
            expires_in: int | None = None
            ll_resp = await client.get(
                f"https://graph.facebook.com/{settings.META_GRAPH_VERSION}/oauth/access_token",
                params={
                    "grant_type": "fb_exchange_token",
                    "client_id": settings.META_APP_ID,
                    "client_secret": settings.META_APP_SECRET,
                    "fb_exchange_token": short_token,
                },
            )
            if ll_resp.is_success:
                ll_body = ll_resp.json()
                long_token = ll_body.get("access_token") or short_token
                expires_in = ll_body.get("expires_in")

            pages_resp = await client.get(
                f"https://graph.facebook.com/{settings.META_GRAPH_VERSION}/me/accounts",
                params={
                    "fields": "id,name,access_token,instagram_business_account{id,username}",
                    "access_token": long_token,
                },
            )
            pages_resp.raise_for_status()
            pages = pages_resp.json().get("data", [])
            if not pages:
                raise ValueError(
                    "No Facebook Pages were granted. Select at least one Facebook Page during Meta login."
                )

            for page in pages:
                page_id = str(page["id"])
                page_name = page.get("name") or f"Facebook Page {page_id}"
                page_token = page.get("access_token") or long_token
                await _upsert_account(
                    db,
                    workspace_id,
                    user_id,
                    PlatformType.FACEBOOK,
                    page_id,
                    page_name,
                    access_token=page_token,
                    expires_in=expires_in,
                    metadata={"oauth_provider": "meta"},
                )
                connected_count += 1

                ig_acct = page.get("instagram_business_account")
                if isinstance(ig_acct, dict) and ig_acct.get("id"):
                    ig_id = str(ig_acct["id"])
                    ig_name = (
                        f"@{ig_acct['username']}"
                        if ig_acct.get("username")
                        else f"Instagram ({page_name})"
                    )
                    await _upsert_account(
                        db,
                        workspace_id,
                        user_id,
                        PlatformType.INSTAGRAM,
                        ig_id,
                        ig_name,
                        access_token=page_token,
                        expires_in=expires_in,
                        metadata={"oauth_provider": "meta", "linked_page_id": page_id},
                    )
                    connected_count += 1

        elif provider == "google":
            tok_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": settings.GOOGLE_CLIENT_ID,
                    "client_secret": settings.GOOGLE_CLIENT_SECRET,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            tok_resp.raise_for_status()
            tok_body = tok_resp.json()
            access_token = tok_body.get("access_token")
            refresh_token = tok_body.get("refresh_token") or ""
            expires_in = tok_body.get("expires_in")
            if not access_token:
                raise ValueError("Google OAuth did not return an access token.")

            sum_resp = await client.get(
                "https://analyticsadmin.googleapis.com/v1beta/accountSummaries",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if sum_resp.status_code == 403:
                raise ValueError(
                    "Enable Google Analytics Admin API in Google Cloud Console (or enter your GA4 Property ID manually in Settings)."
                )
            sum_resp.raise_for_status()
            summaries = sum_resp.json().get("accountSummaries", [])
            for acct_sum in summaries:
                for prop in acct_sum.get("propertySummaries", []):
                    raw_prop = prop.get("property", "")
                    prop_id = raw_prop.replace("properties/", "").strip()
                    if not prop_id:
                        continue
                    prop_name = prop.get("displayName") or f"GA4 Property {prop_id}"
                    await _upsert_account(
                        db,
                        workspace_id,
                        user_id,
                        PlatformType.GA4,
                        prop_id,
                        prop_name,
                        access_token=access_token,
                        refresh_token=refresh_token,
                        expires_in=expires_in,
                        metadata={"oauth_provider": "google"},
                    )
                    connected_count += 1
            if connected_count == 0:
                raise ValueError("No GA4 properties found under this Google account.")

        elif provider == "youtube":
            tok_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": settings.GOOGLE_CLIENT_ID,
                    "client_secret": settings.GOOGLE_CLIENT_SECRET,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            tok_resp.raise_for_status()
            tok_body = tok_resp.json()
            access_token = tok_body.get("access_token")
            refresh_token = tok_body.get("refresh_token") or ""
            expires_in = tok_body.get("expires_in")
            if not access_token:
                raise ValueError("YouTube OAuth did not return an access token.")

            ch_resp = await client.get(
                "https://www.googleapis.com/youtube/v3/channels",
                params={"part": "snippet", "mine": "true"},
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if ch_resp.status_code == 403:
                raise ValueError(
                    "Enable YouTube Data API v3 in Google Cloud Console (or enter your Channel ID manually in Settings)."
                )
            ch_resp.raise_for_status()
            channels = ch_resp.json().get("items", [])
            for ch in channels:
                ch_id = str(ch.get("id", "")).strip()
                if not ch_id:
                    continue
                snippet = ch.get("snippet", {})
                ch_title = snippet.get("title") or snippet.get("customUrl") or f"YouTube ({ch_id})"
                await _upsert_account(
                    db,
                    workspace_id,
                    user_id,
                    PlatformType.YOUTUBE,
                    ch_id,
                    ch_title,
                    access_token=access_token,
                    refresh_token=refresh_token,
                    expires_in=expires_in,
                    metadata={"oauth_provider": "youtube", "custom_url": snippet.get("customUrl")},
                )
                connected_count += 1
            if connected_count == 0:
                raise ValueError("No YouTube channels found under this Google account.")

        elif provider == "linkedin":
            tok_resp = await client.post(
                f"{LinkedInConnector.OAUTH_BASE}/accessToken",
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "client_id": settings.LINKEDIN_CLIENT_ID,
                    "client_secret": settings.LINKEDIN_CLIENT_SECRET,
                },
            )
            tok_resp.raise_for_status()
            tok_body = tok_resp.json()
            access_token = tok_body.get("access_token")
            refresh_token = tok_body.get("refresh_token") or ""
            expires_in = tok_body.get("expires_in")
            if not access_token:
                raise ValueError("LinkedIn OAuth did not return an access token.")

            orgs = await LinkedInConnector().get_authorized_organizations(access_token)
            if not orgs:
                raise ValueError(
                    "No LinkedIn Organization Pages found where you are an Administrator."
                )
            for org in orgs:
                await _upsert_account(
                    db,
                    workspace_id,
                    user_id,
                    PlatformType.LINKEDIN,
                    str(org["organization_id"]),
                    str(org["name"]),
                    access_token=access_token,
                    refresh_token=refresh_token,
                    expires_in=expires_in,
                    metadata={"oauth_provider": "linkedin", "urn": org["organization_urn"]},
                )
                connected_count += 1

    await db.commit()
    return frontend_origin, connected_count


async def refresh_oauth_access_token(
    db: AsyncSession,
    account: ConnectedAccount,
) -> str | None:
    """Refresh an expired OAuth access token for GA4 or LinkedIn when a refresh_token is stored."""
    if not account.encrypted_refresh_token:
        return None
    refresh_token = decrypt_secret(account.encrypted_refresh_token)
    if not refresh_token:
        return None

    settings = get_settings()
    async with httpx.AsyncClient(timeout=30.0) as client:
        if account.platform in (PlatformType.GA4, PlatformType.YOUTUBE):
            if not settings.GOOGLE_CLIENT_ID or not settings.GOOGLE_CLIENT_SECRET:
                return None
            resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": settings.GOOGLE_CLIENT_ID,
                    "client_secret": settings.GOOGLE_CLIENT_SECRET,
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
            )
        elif account.platform == PlatformType.LINKEDIN:
            if not settings.LINKEDIN_CLIENT_ID or not settings.LINKEDIN_CLIENT_SECRET:
                return None
            resp = await client.post(
                f"{LinkedInConnector.OAUTH_BASE}/accessToken",
                data={
                    "grant_type": "refresh_token",
                    "refresh_token": refresh_token,
                    "client_id": settings.LINKEDIN_CLIENT_ID,
                    "client_secret": settings.LINKEDIN_CLIENT_SECRET,
                },
            )
        else:
            return None

        if not resp.is_success:
            logger.warning(
                "OAuth token refresh failed for account %s (%s): status=%s",
                account.id,
                account.platform.value,
                resp.status_code,
            )
            return None

        body = resp.json()
        new_access = body.get("access_token")
        if not new_access:
            return None

        account.encrypted_access_token = encrypt_secret(new_access)
        if body.get("refresh_token"):
            account.encrypted_refresh_token = encrypt_secret(body["refresh_token"])
        if body.get("expires_in"):
            account.token_expires_at = datetime.now(UTC) + timedelta(
                seconds=int(body["expires_in"])
            )
        account.status = AccountStatus.CONNECTED
        account.sync_error = None
        await db.flush()
        return new_access
