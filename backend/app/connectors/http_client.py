import asyncio
from typing import Any

import httpx


class ConnectorError(Exception):
    """Base exception for external platform connector failures."""


class TokenExpiredError(ConnectorError):
    """Raised when the platform rejects an expired or revoked access token."""


class RateLimitError(ConnectorError):
    """Raised when rate limits persist after retries."""


class PermissionDeniedError(ConnectorError):
    """Raised when API product approval or account/organization role is missing."""


async def request_with_retries(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    params: dict[str, Any] | None = None,
    json: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    max_retries: int = 2,
    base_delay: float = 0.5,
) -> httpx.Response:
    """Execute an HTTP request with retry/backoff for 429 and 5xx responses."""
    for attempt in range(max_retries + 1):
        try:
            resp = await client.request(method, url, params=params, json=json, headers=headers)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            if attempt >= max_retries:
                raise ConnectorError(f"Network error calling {url}: {exc}") from exc
            await asyncio.sleep(base_delay * (2**attempt))
            continue

        if resp.status_code == 401:
            raise TokenExpiredError("Access token expired or unauthorized")

        if resp.status_code == 403:
            body_text = resp.text[:400]
            if "expired" in body_text.lower() or "invalid_token" in body_text.lower():
                raise TokenExpiredError("Access token expired or invalid")
            raise PermissionDeniedError(f"API permission denied ({resp.status_code}): {body_text}")

        # Meta returns 400 with OAuth error code 190 for expired/invalid tokens, or 4/17/32/613 for rate limits
        if resp.status_code == 400:
            try:
                err_obj = resp.json().get("error", {})
            except ValueError:
                err_obj = {}
            err_code = err_obj.get("code")
            if err_code == 190:
                raise TokenExpiredError(err_obj.get("message") or "Meta OAuth token expired")
            if err_code in (4, 17, 32, 613):
                if attempt < max_retries:
                    await asyncio.sleep(base_delay * (2**attempt))
                    continue
                raise RateLimitError(err_obj.get("message") or "Meta API rate limit exceeded")

        if resp.status_code == 429 or resp.status_code >= 500:
            if attempt < max_retries:
                retry_after = resp.headers.get("Retry-After")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else base_delay * (2**attempt)
                await asyncio.sleep(min(delay, 5.0))
                continue
            if resp.status_code == 429:
                raise RateLimitError(f"Rate limit exceeded ({resp.status_code})")
            raise ConnectorError(f"Upstream API error ({resp.status_code}): {resp.text[:300]}")

        resp.raise_for_status()
        return resp

    raise ConnectorError(f"Request failed after {max_retries + 1} attempts")
