# Tech Stack, Services, AI & APIs Specification

**Project:** AI Business Intelligence Dashboard & Chatbot  
**Scope:** Single unified backend & platform — built and validated on **our company first**, structured cleanly (`workspace_id`-scoped) to onboard **schools / external clients** later without rebuilding.

---

## 1. Core Application Stack

| Layer | Technology / Library | Purpose & Why It Was Chosen |
| :--- | :--- | :--- |
| **Frontend** | **React + TypeScript + Vite** | Fast SPA architecture with strict type safety aligned with backend OpenAPI schemas. |
| **UI & Styling** | **Tailwind CSS + shadcn/ui** | Clean, modern SaaS dashboard components with minimal boilerplate. |
| **Charts & Visualizations** | **Recharts** | Composable React charts (line, bar, area, pie) for both dashboard widgets and inline charts inside chatbot replies. |
| **Server State & Caching** | **TanStack Query (React Query)** | Handles API caching, loading/error states, and background refetches cleanly. |
| **Backend API** | **Python 3.12+ & FastAPI** | Async, high-performance REST/SSE API with automatic OpenAPI docs and native Pydantic validation. |
| **ASGI Server** | **Uvicorn** (with Gunicorn in prod) | Runs async FastAPI endpoints and Server-Sent Events (SSE) for streaming chatbot responses. |
| **Database** | **PostgreSQL 16+** | Single source of truth: relational multi-tenant tables, window functions (`LAG`/`LEAD`, `PERCENTILE_CONT`) for growth/viral math, `JSONB` for raw platform payloads & flexible Excel rows, and optional `pgvector` for semantic post search. |
| **ORM & Migrations** | **SQLAlchemy 2.0 (async) + Alembic + `psycopg`** | Type-safe async DB access and version-controlled schema migrations. |
| **Excel & Data Engine** | **`openpyxl` + `pandas` / `polars`** | Cleans messy spreadsheets (merged headers, Indian currency formats like `₹4.5L`, mixed dates), infers column types, and computes deterministic analytics. |
| **Background Jobs / Sync** | **APScheduler** (MVP) → **ARQ / Celery + Redis** (scale) | Scheduled daily metric snapshots, OAuth token refresh, and async AI post tagging. |
| **HTTP Client** | **`httpx` (async)** | Calls Meta, Google, YouTube, and LinkedIn REST APIs with retries and timeouts. |

---

## 2. Authentication, Multi-Tenancy & Security Services

All managed **in-house within FastAPI + PostgreSQL** (no paid third-party auth SaaS needed initially):

- **User Auth:** JWT access + refresh tokens (`PyJWT` / `passlib` with `argon2` or `bcrypt` password hashing).
- **Single-Backend Multi-Tenancy:** Every core table carries a `workspace_id` + `role` (`admin`, `executive`/`trustee`, `viewer`). Runs as one workspace for our company today; supports multiple school/client workspaces later with zero schema rewrites.
- **OAuth Token Encryption at Rest:** `cryptography` (**Fernet / AES-GCM**) using a server-side encryption key to encrypt stored Meta, Google, and YouTube access/refresh tokens in PostgreSQL.
- **Secrets Management:** `.env` locally; cloud secret manager (GCP Secret Manager / AWS Secrets Manager / platform env vars) in production.

---

## 3. External Data APIs & Integration Strategy

**Core Rule:** Use **official platform APIs** directly. Do **not** pay for third-party social aggregators (e.g., Phyllo, Ayrshare, Unified.to) — they add recurring fixed costs and still hit the same platform permission rules.

### A. Website Analytics — Google Analytics 4 (GA4)
- **API:** **Google Analytics Data API (`v1beta`)** + `google-analytics-data` Python SDK
- **Auth:** Google OAuth 2.0 (or Service Account for internal company property)
- **Data Pulled:** Visitors, new vs. returning users, sessions, page views, top pages, traffic sources/channels (organic, direct, referral, social), country/city, device breakdown, average engagement time, conversion events.
- **Cost:** Free (subject to standard GA4 Data API quotas).
- **Priority:** **First connector to wire** (fastest setup, reliable historical queries).

### B. Meta Ecosystem — Instagram & Facebook
- **API:** **Meta Graph API** (covers both **Instagram Graph API** and **Facebook Pages API** through one Meta App)
- **Auth:** Meta OAuth 2.0 (Long-Lived User/Page Tokens, refreshed via background job)
- **Account Prerequisites:** Instagram must be a **Business or Creator** account linked to a **Facebook Page**.
- **Data Pulled:**
  - *Account-level (stored as daily snapshots):* Followers/fans, reach, views/impressions, profile views.
  - *Post/Reel-level:* Caption, media type (`IMAGE`, `CAROUSEL_ALBUM`, `VIDEO`/`REEL`), permalink, thumbnail/media URL, likes, comments, shares, saves, reach, views.
- **Important Caveats:**
  - **Company Phase:** Runs in Meta **Development Mode** (with team members added as App Admins/Testers) — no App Review needed to pull your own company's data.
  - **Future School/Client Phase:** Requires **Meta App Review + Business Verification** before external clients can connect their accounts.
  - Meta regularly consolidates metrics (e.g., moving toward unified `views` across formats), so raw payloads are stored in `JSONB` alongside a normalized canonical schema.
- **Cost:** Free (no per-call API fee).

### C. YouTube Analytics
- **APIs (Two required):**
  1. **YouTube Data API v3:** Channel subscribers, video list, titles, descriptions, tags, views, likes, comments.
  2. **YouTube Analytics API:** Watch time, average view duration, subscriber gains/losses per video, traffic sources.
- **Auth:** Google OAuth 2.0 (shared Google Cloud project with GA4, additional YouTube scopes).
- **Cost:** Free within default daily API quota.

### D. LinkedIn Analytics
- **Official API:** **LinkedIn Community Management API** (Organization Page statistics & share analytics).
- **Reality Check / Strategy:** LinkedIn requires strict manual partner/app approval that can take weeks or be rejected for early apps.
  - **Phase 1 (Company Demo):** Use LinkedIn's native **Analytics Export (`.xlsx` / `.csv`)** uploaded through our **Excel Hub** so we have full LinkedIn metrics on day one without blocking on API approval.
  - **Phase 2 (Later):** Plug in the LinkedIn Community Management API once app approval is granted.
- **Cost:** ₹0 API fee (subject to approval).

### E. Excel / Spreadsheet Ingestion ("Excel DB")
- **Libraries:** `openpyxl` + `pandas` (no external paid API).
- **Use Cases:** Company revenue/leads/expenses, offline campaign reports, LinkedIn CSV/XLSX exports today — and school admissions/fees/budgets later.

---

## 4. AI Layer & Services

### Primary AI Engine: **Google Gemini API**
- **SDK:** Official **`google-genai`** Python SDK.
- **Model Strategy:**
  - **Primary / Chat & Classification:** **Gemini Flash** (e.g., Gemini 3.8 Flash) for fast tool-calling, summarization, and post topic/hook tagging.
  - **Optional Complex Analysis:** Escalate to a Pro-tier Gemini model only for heavy multi-month executive reports if needed.
- **How AI Is Used (3 Clear Roles):**
  1. **Ingestion-Time Post Intelligence (Multimodal):** When a post is synced, Gemini analyzes caption + hashtags + thumbnail/video to tag `topic_category`, `content_format`, `hook_style`, and `sentiment` once and saves them in PostgreSQL.
  2. **Natural-Language Chatbot (Tool-Calling):** Gemini does **not** scan the whole database or calculate KPIs. It calls deterministic, `workspace_id`-scoped FastAPI analytics functions (`get_overview_kpis`, `compare_periods`, `get_top_posts`, `analyze_viral_outliers`, `get_ga4_breakdown`, `query_excel_dataset`) and turns verified numbers into clear answers + chart specs.
  3. **Automated Executive Summaries:** Generates weekly/monthly written briefings with anomaly highlights and content recommendations.

### Optional Future / Privacy Fallback: **Local AI (Ollama / LiteLLM)**
- **Design Pattern:** Wrap Gemini behind a thin Python `LLMProvider` interface inside `ai_service.py`.
- **When to Enable:** Not needed for the initial company build (adds GPU/RAM hosting overhead). Can be switched on later via Ollama (e.g., Qwen / Llama models) if a future school or enterprise client requires **100% on-premise / zero-cloud AI** for sensitive student or financial records.

### Gemini API Pricing & Privacy Notes
- **Pricing (Gemini 3.8 Flash reference):**
  - *Free Tier:* ₹0, rate-limited — **note:** Google's free-tier terms allow prompts/data to be used to improve Google products. Use only for non-sensitive testing.
  - *Paid Tier (use for real company & future school data):* Currently listed at **$0.75 / 1M input tokens** and **$3.75 / 1M output tokens** (introductory rate through Dec 31, 2026; scheduled to rise to **$1.50 / 1M input** and **$7.50 / 1M output** starting Jan 1, 2027). Output pricing includes thinking/reasoning tokens, so keep thinking budgets bounded on routine classification and Q&A calls.

---

## 5. Hosting & Infrastructure

| Environment | Recommended Setup | Notes |
| :--- | :--- | :--- |
| **Local Development** | Docker Compose (**PostgreSQL 16 + pgvector** + Redis) + local Vite & Uvicorn | Zero cloud cost while building and testing on company accounts. |
| **Production (Company Demo)** | **Backend:** Cloud Run / Railway / Render<br>**Frontend:** Vercel / Cloudflare Pages / Cloud Run<br>**DB:** Managed PostgreSQL (Supabase / Neon / Cloud SQL) | Low fixed cost, automatic TLS, easy env var management. |

---

## 6. Estimated Monthly Service Cost

| Stage | Infrastructure + DB | APIs (Meta, GA4, YT) | Gemini AI API | Estimated Total / Month |
| :--- | :--- | :--- | :--- | :--- |
| **Local Dev & Internal Testing** | ₹0 (Local Docker) | ₹0 | ₹0 (Free tier for non-sensitive tests) or ~₹100–₹300 (Paid) | **₹0 – ₹300** |
| **Live Company Deployment** | ₹800 – ₹2,500 (Managed Postgres + Cloud Run/Render) | ₹0 | ₹200 – ₹800 (Paid Flash, SQL-first architecture) | **₹1,000 – ₹3,300** |
| **Multi-Client / School SaaS (5–15 orgs)** | ₹3,000 – ₹10,000 (Scaled Postgres + Redis Worker + Hosting) | ₹0 | ₹1,000 – ₹4,000 | **₹4,000 – ₹14,000+** |

*Estimates depend on number of connected accounts, media/video analysis volume, and hosting tier.*
