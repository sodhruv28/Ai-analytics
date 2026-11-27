import re

HASHTAG_RE = re.compile(r"#([A-Za-z0-9_]+)")


def extract_hashtags(caption: str) -> list[str]:
    """Extract unique lowercase hashtags from a social post caption preserving order."""
    if not caption:
        return []
    seen: set[str] = set()
    tags: list[str] = []
    for match in HASHTAG_RE.findall(caption):
        tag = f"#{match.lower()}"
        if tag not in seen:
            seen.add(tag)
            tags.append(tag)
    return tags


def compute_engagement_rate(
    likes: int | None,
    comments: int | None,
    shares: int | None,
    saves: int | None,
    reach: int | None,
    views: int | None,
    impressions: int | None = None,
    reposts: int | None = None,
) -> float | None:
    """
    Compute post engagement rate (%) without treating unavailable denominators as zero.

    Formula:
      engagement_rate = (total_engagements / denominator) * 100
    Denominator priority:
      1. reach (unique viewers — IG/FB standard)
      2. impressions (LinkedIn impression-based denominator)
      3. views (fallback where reach/impressions unavailable)
    Returns None when no positive denominator is available.
    """
    denominator = next((d for d in (reach, impressions, views) if d is not None and d > 0), None)
    if denominator is None:
        return None

    interaction_parts = [v for v in (likes, comments, shares, reposts, saves) if v is not None]
    if not interaction_parts:
        return None
    total_engagements = sum(max(v, 0) for v in interaction_parts)
    return round((total_engagements / denominator) * 100.0, 2)
