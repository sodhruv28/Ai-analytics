import logging
from abc import ABC, abstractmethod
from datetime import date, timedelta
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.analytics import PlatformType
from app.models.excel import ExcelDataset
from app.services import analytics_engine, excel_service

logger = logging.getLogger(__name__)


class LLMProvider(ABC):
    """Provider abstraction so Gemini is primary and local AI (Ollama) can plug in later."""

    @abstractmethod
    async def generate_grounded_answer(
        self,
        question: str,
        tool_executor: Any,
        history: list[dict[str, str]] | None = None,
    ) -> dict:
        """Return {'answer': str, 'tool_calls': list[dict], 'chart_spec': dict | None}."""


def _build_chart_spec_from_tool(tool_name: str, result: dict) -> dict | None:
    """Derive a Recharts-friendly chart spec from deterministic tool output."""
    if tool_name == "get_overview_kpis" and result.get("platform_breakdown"):
        return {
            "type": "bar",
            "title": "Platform Performance Breakdown",
            "xKey": "platform",
            "yKeys": ["views", "engagements"],
            "data": result["platform_breakdown"],
        }
    if tool_name == "get_website_analytics" and result.get("daily_series"):
        return {
            "type": "line",
            "title": "Website Sessions & Page Views",
            "xKey": "date",
            "yKeys": ["sessions", "page_views"],
            "data": result["daily_series"],
        }
    if tool_name == "query_excel_dataset" and result.get("rows") and result.get("group_by"):
        metric = result.get("metric_column") or "count"
        return {
            "type": "bar",
            "title": f"{result.get('dataset', 'Dataset')} by {result['group_by']}",
            "xKey": result["group_by"],
            "yKeys": [metric],
            "data": result["rows"],
        }
    return None


class WorkspaceToolExecutor:
    """Executes read-only analytics tools strictly scoped to the authenticated workspace_id."""

    def __init__(self, db: AsyncSession, workspace_id: UUID) -> None:
        self.db = db
        self.workspace_id = workspace_id
        self.executed_calls: list[dict] = []
        self.latest_chart: dict | None = None

    async def execute(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        today = date.today()
        default_start = today - timedelta(days=30)

        try:
            if name == "get_overview_kpis":
                start = date.fromisoformat(args.get("start_date") or default_start.isoformat())
                end = date.fromisoformat(args.get("end_date") or today.isoformat())
                result = await analytics_engine.get_overview_kpis(self.db, self.workspace_id, start, end)
                result["start_date"] = result["start_date"].isoformat()
                result["end_date"] = result["end_date"].isoformat()
            elif name == "compare_periods":
                plat = PlatformType(args["platform"]) if args.get("platform") else None
                result = await analytics_engine.compare_periods(
                    self.db,
                    self.workspace_id,
                    metric=args.get("metric", "views"),
                    current_start=date.fromisoformat(args["current_start"]),
                    current_end=date.fromisoformat(args["current_end"]),
                    previous_start=date.fromisoformat(args["previous_start"]),
                    previous_end=date.fromisoformat(args["previous_end"]),
                    platform=plat,
                )
                for k in ("current_start", "current_end", "previous_start", "previous_end"):
                    result[k] = result[k].isoformat()
            elif name == "get_follower_growth":
                plat = PlatformType(args["platform"]) if args.get("platform") else None
                start = date.fromisoformat(args["start_date"]) if args.get("start_date") else None
                end = date.fromisoformat(args["end_date"]) if args.get("end_date") else None
                result = await analytics_engine.get_follower_growth(
                    self.db,
                    self.workspace_id,
                    granularity=args.get("granularity", "daily"),
                    platform=plat,
                    start_date=start,
                    end_date=end,
                )
            elif name == "get_content_performance":
                plat = PlatformType(args["platform"]) if args.get("platform") else None
                start = date.fromisoformat(args["start_date"]) if args.get("start_date") else None
                end = date.fromisoformat(args["end_date"]) if args.get("end_date") else None
                result = await analytics_engine.get_content_performance(
                    self.db,
                    self.workspace_id,
                    group_by=args.get("group_by", "media_type"),
                    platform=plat,
                    start_date=start,
                    end_date=end,
                )
            elif name == "get_posts":
                plat = PlatformType(args["platform"]) if args.get("platform") else None
                start = date.fromisoformat(args["start_date"]) if args.get("start_date") else None
                end = date.fromisoformat(args["end_date"]) if args.get("end_date") else None
                posts = await analytics_engine.get_posts(
                    self.db,
                    self.workspace_id,
                    platform=plat,
                    sort_by=args.get("sort_by", "engagement"),
                    topic=args.get("topic"),
                    start_date=start,
                    end_date=end,
                    limit=min(int(args.get("limit", 10)), 25),
                )
                result = {
                    "posts": [
                        {
                            "platform": p.platform.value,
                            "published_at": p.published_at.isoformat(),
                            "media_type": p.media_type,
                            "caption": p.caption[:180],
                            "likes": p.likes,
                            "comments": p.comments,
                            "shares": p.shares,
                            "reposts": p.reposts,
                            "saves": p.saves,
                            "views": p.views,
                            "reach": p.reach,
                            "impressions": p.impressions,
                            "engagement_rate": p.engagement_rate,
                            "viral_score": p.viral_score,
                            "ai_topic": p.ai_topic,
                        }
                        for p in posts
                    ]
                }
            elif name == "analyze_viral_outliers":
                plat = PlatformType(args["platform"]) if args.get("platform") else None
                result = await analytics_engine.analyze_viral_outliers(
                    self.db,
                    self.workspace_id,
                    platform=plat,
                    threshold_multiplier=float(args.get("threshold_multiplier", 2.0)),
                )
            elif name == "get_website_analytics":
                start = date.fromisoformat(args.get("start_date") or default_start.isoformat())
                end = date.fromisoformat(args.get("end_date") or today.isoformat())
                result = await analytics_engine.get_website_analytics(
                    self.db,
                    self.workspace_id,
                    start,
                    end,
                    granularity=args.get("granularity", "daily"),
                )
            elif name == "list_excel_datasets":
                datasets = (
                    await self.db.execute(
                        select(ExcelDataset).where(ExcelDataset.workspace_id == self.workspace_id)
                    )
                ).scalars().all()
                result = {
                    "datasets": [
                        {
                            "id": str(d.id),
                            "name": d.name,
                            "category": d.category,
                            "row_count": d.row_count,
                            "columns": d.columns_schema,
                        }
                        for d in datasets
                    ]
                }
            elif name == "query_excel_dataset":
                start = date.fromisoformat(args["start_date"]) if args.get("start_date") else None
                end = date.fromisoformat(args["end_date"]) if args.get("end_date") else None
                result = await excel_service.query_dataset(
                    self.db,
                    self.workspace_id,
                    dataset_id=UUID(args["dataset_id"]),
                    group_by=args.get("group_by"),
                    metric_column=args.get("metric_column"),
                    aggregation=args.get("aggregation", "sum"),
                    start_date=start,
                    end_date=end,
                )
            else:
                result = {"error": f"Unknown tool: {name}"}
        except (ValueError, KeyError, TypeError) as exc:
            result = {"error": f"Invalid tool parameters for {name}: {exc}"}

        self.executed_calls.append({"tool": name, "args": args})
        chart = _build_chart_spec_from_tool(name, result)
        if chart:
            self.latest_chart = chart
        return result


class GeminiProvider(LLMProvider):
    """Google Gemini API provider using function calling over verified backend tools."""

    SYSTEM_PROMPT = (
        "You are Tactiqs AI Copilot, the dedicated Business Intelligence assistant for this company workspace.\n\n"
        "STRICT DOMAIN SCOPE:\n"
        "- You ONLY answer questions about this workspace's social media analytics (Instagram, Facebook, LinkedIn), "
        "Google Analytics 4 (GA4) website performance, uploaded Excel/CSV spreadsheets, marketing/content KPIs, "
        "or how to use Tactiqs.\n"
        "- OFF-TOPIC REFUSAL: If a user asks about anything unrelated to their analytics, marketing/business data, "
        "or spreadsheets (such as general knowledge or trivia like 'what is earth', math homework, coding help, news, "
        "weather, recipes, or personal advice), DO NOT answer the off-topic question and DO NOT include general trivia "
        "or side notes. Politely refuse in 1-2 concise sentences and suggest 2-3 analytics questions you can help with "
        "(for example comparing platform engagement, reviewing GA4 traffic channels, or querying an uploaded Excel sheet).\n"
        "- GREETINGS: For brief greetings ('hi', 'hello', 'help'), respond concisely with what Tactiqs data you can analyze.\n\n"
        "DATA GROUNDING & ACCURACY:\n"
        "- Always retrieve real numbers using your tools before answering any analytics question.\n"
        "- Never invent, estimate, or guess numbers. If a metric is missing, null, or zero, state that clearly "
        "(e.g. 'Unavailable' or '0').\n"
        "- When explaining why a post outperformed, cite observed metrics, format, and topic correlations rather than "
        "claiming unproven causation.\n"
        "- Keep responses concise, executive-ready, and easy to scan."
    )

    @classmethod
    def build_system_prompt(cls) -> str:
        return f"{cls.SYSTEM_PROMPT}\n\nToday's date is {date.today().isoformat()}."

    def __init__(
        self,
        api_key: str,
        model: str,
        api_version: str = "v1beta",
        fallback_model: str = "",
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.api_version = api_version
        self.fallback_model = fallback_model

    async def generate_grounded_answer(
        self,
        question: str,
        tool_executor: WorkspaceToolExecutor,
        history: list[dict[str, str]] | None = None,
    ) -> dict:
        from google import genai
        from google.genai import errors as genai_errors
        from google.genai import types

        client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(api_version=self.api_version),
        )

        tool_declarations = types.Tool(
            function_declarations=[
                types.FunctionDeclaration(
                    name="get_overview_kpis",
                    description="Get cross-platform social and website overview KPIs for a date range.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                            "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                        },
                    },
                ),
                types.FunctionDeclaration(
                    name="compare_periods",
                    description="Compare a metric (views, reach, impressions, engagements, posts, sessions, active_users, users, page_views) between two periods.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "metric": {"type": "string"},
                            "platform": {"type": "string", "enum": ["instagram", "facebook", "linkedin"]},
                            "current_start": {"type": "string"},
                            "current_end": {"type": "string"},
                            "previous_start": {"type": "string"},
                            "previous_end": {"type": "string"},
                        },
                        "required": ["metric", "current_start", "current_end", "previous_start", "previous_end"],
                    },
                ),
                types.FunctionDeclaration(
                    name="get_follower_growth",
                    description="Get daily, weekly, or monthly follower growth series.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "granularity": {"type": "string", "enum": ["daily", "weekly", "monthly"]},
                            "platform": {"type": "string", "enum": ["instagram", "facebook", "linkedin"]},
                            "start_date": {"type": "string"},
                            "end_date": {"type": "string"},
                        },
                    },
                ),
                types.FunctionDeclaration(
                    name="get_content_performance",
                    description="Compare content performance grouped by media_type or ai_topic.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "group_by": {"type": "string", "enum": ["media_type", "ai_topic"]},
                            "platform": {"type": "string", "enum": ["instagram", "facebook", "linkedin"]},
                            "start_date": {"type": "string"},
                            "end_date": {"type": "string"},
                        },
                    },
                ),
                types.FunctionDeclaration(
                    name="get_posts",
                    description="Fetch top or recent social posts filtered by platform, date range, or AI topic.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "platform": {"type": "string", "enum": ["instagram", "facebook", "linkedin"]},
                            "sort_by": {"type": "string", "enum": ["engagement", "engagement_rate", "views", "reach", "impressions", "likes", "comments", "viral_score", "recent"]},
                            "topic": {"type": "string"},
                            "start_date": {"type": "string"},
                            "end_date": {"type": "string"},
                            "limit": {"type": "integer"},
                        },
                    },
                ),
                types.FunctionDeclaration(
                    name="analyze_viral_outliers",
                    description="Find viral posts exceeding a median multiplier and summarize top topics/formats.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "platform": {"type": "string", "enum": ["instagram", "facebook", "linkedin"]},
                            "threshold_multiplier": {"type": "number"},
                        },
                    },
                ),
                types.FunctionDeclaration(
                    name="get_website_analytics",
                    description="Get GA4 website traffic overview, time series (daily/weekly/monthly), channels, traffic sources, and landing pages.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "start_date": {"type": "string"},
                            "end_date": {"type": "string"},
                            "granularity": {"type": "string", "enum": ["daily", "weekly", "monthly"]},
                        },
                    },
                ),
                types.FunctionDeclaration(
                    name="list_excel_datasets",
                    description="List uploaded spreadsheets and their columns.",
                    parameters_json_schema={"type": "object", "properties": {}},
                ),
                types.FunctionDeclaration(
                    name="query_excel_dataset",
                    description="Aggregate or inspect an uploaded spreadsheet by dataset_id with optional date filtering.",
                    parameters_json_schema={
                        "type": "object",
                        "properties": {
                            "dataset_id": {"type": "string"},
                            "group_by": {"type": "string"},
                            "metric_column": {"type": "string"},
                            "aggregation": {"type": "string", "enum": ["sum", "avg", "min", "max", "count"]},
                            "start_date": {"type": "string"},
                            "end_date": {"type": "string"},
                        },
                        "required": ["dataset_id"],
                    },
                ),
            ]
        )

        contents: list[Any] = []
        for turn in history or []:
            text = (turn.get("content") or "").strip()
            if not text:
                continue
            role = "user" if turn.get("role") == "user" else "model"
            contents.append(types.Content(role=role, parts=[types.Part.from_text(text=text)]))
        contents.append(types.Content(role="user", parts=[types.Part.from_text(text=question)]))

        config = types.GenerateContentConfig(
            system_instruction=self.build_system_prompt(),
            tools=[tool_declarations],
        )

        response = None
        active_model = self.model
        try:
            for _ in range(4):
                try:
                    response = await client.aio.models.generate_content(
                        model=active_model,
                        contents=contents,
                        config=config,
                    )
                except (genai_errors.ServerError, genai_errors.ClientError) as exc:
                    is_retryable = isinstance(exc, genai_errors.ServerError) or getattr(exc, "code", None) == 429
                    if is_retryable and self.fallback_model and active_model != self.fallback_model:
                        logger.warning("Gemini model %s failed (%s); switching to %s", active_model, exc, self.fallback_model)
                        active_model = self.fallback_model
                        response = await client.aio.models.generate_content(
                            model=active_model,
                            contents=contents,
                            config=config,
                        )
                    else:
                        raise

                if not response.function_calls:
                    break

                contents.append(response.candidates[0].content)
                function_parts = []
                for call in response.function_calls:
                    output = await tool_executor.execute(call.name, dict(call.args or {}))
                    function_parts.append(
                        types.Part.from_function_response(name=call.name, response={"result": output})
                    )
                contents.append(types.Content(role="user", parts=function_parts))
        except genai_errors.ClientError as exc:
            logger.error("Gemini client error (code=%s): %s", getattr(exc, "code", None), exc)
            fallback = await DeterministicFallbackProvider().generate_grounded_answer(
                question, tool_executor, history=history
            )
            fallback["answer"] = (
                f"{fallback['answer']} [AI configuration error; showing grounded tool metrics instead.]"
            )
            return fallback
        except (genai_errors.APIError, httpx.HTTPError) as exc:
            logger.warning("Gemini API unavailable: %s", exc)
            fallback = await DeterministicFallbackProvider().generate_grounded_answer(
                question, tool_executor, history=history
            )
            fallback["answer"] = (
                f"{fallback['answer']} [Gemini AI temporarily unavailable; showing grounded tool metrics instead.]"
            )
            return fallback

        answer_text = (response.text if response else "") or "Unable to generate a response."
        return {
            "answer": answer_text,
            "tool_calls": tool_executor.executed_calls,
            "chart_spec": tool_executor.latest_chart,
        }


class DeterministicFallbackProvider(LLMProvider):
    """Used when GEMINI_API_KEY is unset so grounded backend tools remain testable."""

    async def generate_grounded_answer(
        self,
        question: str,
        tool_executor: WorkspaceToolExecutor,
        history: list[dict[str, str]] | None = None,
    ) -> dict:
        q = question.lower()
        if any(w in q for w in ("viral", "outlier")):
            data = await tool_executor.execute("analyze_viral_outliers", {})
            summary = f"Found {data['outlier_count']} viral outlier posts (>= {data['threshold_multiplier']}x median)."
        elif any(w in q for w in ("website", "traffic", "ga4", "visitor", "session")):
            data = await tool_executor.execute("get_website_analytics", {})
            totals = data["totals"]
            summary = (
                f"Website totals: {totals['sessions']} sessions, {totals['total_users']} users, "
                f"{totals['page_views']} page views."
            )
        elif any(w in q for w in ("excel", "sheet", "spreadsheet", "revenue", "csv")):
            data = await tool_executor.execute("list_excel_datasets", {})
            summary = f"Found {len(data['datasets'])} uploaded dataset(s) in this workspace."
        elif any(w in q for w in ("post", "liked", "commented", "reel", "instagram", "youtube")):
            data = await tool_executor.execute("get_posts", {"limit": 5})
            summary = f"Retrieved top {len(data['posts'])} post(s) sorted by engagement."
        else:
            data = await tool_executor.execute("get_overview_kpis", {})
            summary = (
                f"Overview: {data['total_followers']} followers, {data['total_views']} views, "
                f"{data['total_engagements']} engagements, and {data['website_sessions']} website sessions."
            )

        return {
            "answer": f"{summary} (Set GEMINI_API_KEY in .env for full natural-language AI reasoning.)",
            "tool_calls": tool_executor.executed_calls,
            "chart_spec": tool_executor.latest_chart,
        }


def get_llm_provider() -> LLMProvider:
    settings = get_settings()
    if settings.GEMINI_API_KEY:
        return GeminiProvider(
            api_key=settings.GEMINI_API_KEY,
            model=settings.GEMINI_MODEL,
            api_version=settings.GEMINI_API_VERSION,
            fallback_model=settings.GEMINI_FALLBACK_MODEL,
        )
    return DeterministicFallbackProvider()
