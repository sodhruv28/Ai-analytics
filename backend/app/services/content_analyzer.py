import json
import logging

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def heuristic_tag_post(caption: str, media_type: str) -> dict:
    """Fast deterministic fallback classifier when GEMINI_API_KEY is not configured."""
    text = (caption or "").lower()
    if any(k in text for k in ("launch", "release", "new feature", "product", "update")):
        topic = "product_launch"
    elif any(k in text for k in ("hire", "hiring", "team", "culture", "behind the scenes")):
        topic = "culture_team"
    elif any(k in text for k in ("tip", "how to", "guide", "tutorial", "learn")):
        topic = "educational"
    elif any(k in text for k in ("client", "case study", "testimonial", "review", "achievement")):
        topic = "social_proof"
    else:
        topic = "brand_update"

    return {
        "ai_topic": topic,
        "ai_format_style": media_type or "post",
        "ai_sentiment": "positive",
        "ai_summary": (caption or "")[:140],
    }


async def analyze_post_content(caption: str, media_type: str) -> dict:
    """Tag post topic, format style, sentiment, and summary once during ingestion."""
    settings = get_settings()
    if not settings.GEMINI_API_KEY or not caption.strip():
        return heuristic_tag_post(caption, media_type)

    try:
        from google import genai
        from google.genai import errors as genai_errors
        from google.genai import types

        client = genai.Client(
            api_key=settings.GEMINI_API_KEY,
            http_options=types.HttpOptions(api_version=settings.GEMINI_API_VERSION),
        )
        prompt = (
            "Classify this social media post into a concise JSON object with keys: "
            "ai_topic (snake_case short category like product_launch, educational, social_proof, culture_team, event, promotion), "
            "ai_format_style (short label), ai_sentiment (positive|neutral|negative), and ai_summary (1 sentence).\n"
            f"Media type: {media_type}\nCaption: {caption[:1500]}"
        )
        try:
            response = await client.aio.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(response_mime_type="application/json"),
            )
        except genai_errors.ServerError:
            if settings.GEMINI_FALLBACK_MODEL and settings.GEMINI_FALLBACK_MODEL != settings.GEMINI_MODEL:
                response = await client.aio.models.generate_content(
                    model=settings.GEMINI_FALLBACK_MODEL,
                    contents=prompt,
                    config=types.GenerateContentConfig(response_mime_type="application/json"),
                )
            else:
                raise
        parsed = json.loads(response.text or "{}")
        return {
            "ai_topic": str(parsed.get("ai_topic") or "general")[:120],
            "ai_format_style": str(parsed.get("ai_format_style") or media_type)[:80],
            "ai_sentiment": str(parsed.get("ai_sentiment") or "neutral")[:40],
            "ai_summary": str(parsed.get("ai_summary") or caption[:140]),
        }
    except (genai_errors.APIError, httpx.HTTPError, json.JSONDecodeError, ValueError, TypeError, KeyError, RuntimeError, OSError) as exc:
        logger.warning("Content tagging fell back to heuristic classifier: %s", exc)
        return heuristic_tag_post(caption, media_type)
