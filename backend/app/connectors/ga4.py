from datetime import date, timedelta
from typing import Any

import httpx

from app.connectors.base import CanonicalGA4BreakdownRow, CanonicalGA4Day
from app.connectors.http_client import request_with_retries


def _parse_ga4_date(raw_date: str) -> date:
    return date(int(raw_date[:4]), int(raw_date[4:6]), int(raw_date[6:8]))


def _metric_int(vals: list[dict], idx: int) -> int | None:
    if idx >= len(vals):
        return None
    raw = vals[idx].get("value")
    return int(float(raw)) if raw is not None else None


def _metric_float(vals: list[dict], idx: int, scale: float = 1.0) -> float | None:
    if idx >= len(vals):
        return None
    raw = vals[idx].get("value")
    return round(float(raw) * scale, 2) if raw is not None else None


class GA4Connector:
    """Official Google Analytics 4 Data API (v1beta) connector with compatible report queries."""

    DATA_API_BASE = "https://analyticsdata.googleapis.com/v1beta"

    async def _run_paginated_report(
        self,
        client: httpx.AsyncClient,
        clean_property: str,
        access_token: str,
        base_payload: dict[str, Any],
        page_size: int = 1000,
    ) -> list[dict]:
        """Run a GA4 report with offset pagination until all rows are collected."""
        all_rows: list[dict] = []
        offset = 0
        headers = {"Authorization": f"Bearer {access_token}"}

        while True:
            payload = {**base_payload, "limit": page_size, "offset": offset}
            resp = await request_with_retries(
                client,
                "POST",
                f"{self.DATA_API_BASE}/properties/{clean_property}:runReport",
                json=payload,
                headers=headers,
            )
            body = resp.json()
            rows = body.get("rows", [])
            if not rows:
                break
            all_rows.extend(rows)
            offset += len(rows)
            raw_row_count = body.get("rowCount")
            if raw_row_count is not None:
                if offset >= int(raw_row_count):
                    break
            elif len(rows) < page_size:
                break

        return all_rows

    async def fetch_daily_metrics(
        self,
        property_id: str,
        access_token: str,
        days: int = 30,
    ) -> list[CanonicalGA4Day]:
        """Fetch compatible daily overview metrics (activeUsers, totalUsers, sessions, pageViews, engagement)."""
        start_date = (date.today() - timedelta(days=days)).isoformat()
        end_date = date.today().isoformat()
        clean_property = property_id.replace("properties/", "")

        base_payload = {
            "dateRanges": [{"startDate": start_date, "endDate": end_date}],
            "dimensions": [{"name": "date"}],
            "metrics": [
                {"name": "activeUsers"},
                {"name": "totalUsers"},
                {"name": "newUsers"},
                {"name": "sessions"},
                {"name": "engagedSessions"},
                {"name": "engagementRate"},
                {"name": "screenPageViews"},
                {"name": "averageSessionDuration"},
                {"name": "bounceRate"},
                {"name": "conversions"},
            ],
        }

        async with httpx.AsyncClient(timeout=30.0) as client:
            rows = await self._run_paginated_report(client, clean_property, access_token, base_payload)

        results: list[CanonicalGA4Day] = []
        for row in rows:
            parsed_date = _parse_ga4_date(row["dimensionValues"][0]["value"])
            vals = row.get("metricValues", [])
            results.append(
                CanonicalGA4Day(
                    metric_date=parsed_date,
                    active_users=_metric_int(vals, 0),
                    total_users=_metric_int(vals, 1),
                    new_users=_metric_int(vals, 2),
                    sessions=_metric_int(vals, 3),
                    engaged_sessions=_metric_int(vals, 4),
                    engagement_rate=_metric_float(vals, 5, scale=100.0),
                    page_views=_metric_int(vals, 6),
                    avg_engagement_time_sec=_metric_float(vals, 7),
                    bounce_rate=_metric_float(vals, 8, scale=100.0),
                    conversions=_metric_int(vals, 9),
                )
            )
        return results

    async def fetch_traffic_breakdowns(
        self,
        property_id: str,
        access_token: str,
        days: int = 30,
    ) -> list[CanonicalGA4BreakdownRow]:
        """Fetch compatible daily traffic source, medium, and default channel group breakdowns."""
        start_date = (date.today() - timedelta(days=days)).isoformat()
        end_date = date.today().isoformat()
        clean_property = property_id.replace("properties/", "")

        base_payload = {
            "dateRanges": [{"startDate": start_date, "endDate": end_date}],
            "dimensions": [
                {"name": "date"},
                {"name": "sessionSource"},
                {"name": "sessionMedium"},
                {"name": "sessionDefaultChannelGroup"},
            ],
            "metrics": [
                {"name": "activeUsers"},
                {"name": "sessions"},
                {"name": "engagedSessions"},
                {"name": "engagementRate"},
            ],
        }

        async with httpx.AsyncClient(timeout=30.0) as client:
            rows = await self._run_paginated_report(client, clean_property, access_token, base_payload)

        results: list[CanonicalGA4BreakdownRow] = []
        for row in rows:
            dims = [d.get("value", "") for d in row.get("dimensionValues", [])]
            parsed_date = _parse_ga4_date(dims[0])
            source = dims[1] or "(not set)"
            medium = dims[2] or "(not set)"
            channel = dims[3] or "Unassigned"
            vals = row.get("metricValues", [])
            results.append(
                CanonicalGA4BreakdownRow(
                    metric_date=parsed_date,
                    breakdown_type="traffic_source",
                    dimension_key=f"{channel}::{source}/{medium}"[:500],
                    dimension_meta={
                        "channel_group": channel,
                        "source": source,
                        "medium": medium,
                        "source_medium": f"{source} / {medium}",
                    },
                    active_users=_metric_int(vals, 0),
                    sessions=_metric_int(vals, 1),
                    engaged_sessions=_metric_int(vals, 2),
                    engagement_rate=_metric_float(vals, 3, scale=100.0),
                )
            )
        return results

    async def fetch_landing_page_breakdowns(
        self,
        property_id: str,
        access_token: str,
        days: int = 30,
    ) -> list[CanonicalGA4BreakdownRow]:
        """Fetch compatible daily landing page performance breakdowns."""
        start_date = (date.today() - timedelta(days=days)).isoformat()
        end_date = date.today().isoformat()
        clean_property = property_id.replace("properties/", "")

        base_payload = {
            "dateRanges": [{"startDate": start_date, "endDate": end_date}],
            "dimensions": [{"name": "date"}, {"name": "landingPage"}],
            "metrics": [
                {"name": "screenPageViews"},
                {"name": "sessions"},
                {"name": "activeUsers"},
                {"name": "engagementRate"},
            ],
        }

        async with httpx.AsyncClient(timeout=30.0) as client:
            rows = await self._run_paginated_report(client, clean_property, access_token, base_payload)

        results: list[CanonicalGA4BreakdownRow] = []
        for row in rows:
            dims = [d.get("value", "") for d in row.get("dimensionValues", [])]
            parsed_date = _parse_ga4_date(dims[0])
            landing_page = (dims[1] or "/")[:500]
            vals = row.get("metricValues", [])
            results.append(
                CanonicalGA4BreakdownRow(
                    metric_date=parsed_date,
                    breakdown_type="landing_page",
                    dimension_key=landing_page,
                    dimension_meta={"landing_page": landing_page},
                    page_views=_metric_int(vals, 0),
                    sessions=_metric_int(vals, 1),
                    active_users=_metric_int(vals, 2),
                    engagement_rate=_metric_float(vals, 3, scale=100.0),
                )
            )
        return results
