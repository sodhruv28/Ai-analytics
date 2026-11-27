# AI Business Intelligence — Backend

Single unified **FastAPI + PostgreSQL** backend designed to power our company's analytics & AI assistant first, and seamlessly onboard schools/clients later via `workspace_id`-scoped multi-tenancy.

## Quick Start

1. **Start PostgreSQL (via Docker):**
   ```powershell
   docker compose up -d postgres
   ```

2. **Create virtual environment & install dependencies:**
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```

3. **Configure environment:**
   ```powershell
   copy .env.example .env
   # Update SECRET_KEY, ENCRYPTION_KEY, and GEMINI_API_KEY
   ```

4. **Run database migrations:**
   ```powershell
   alembic upgrade head
   ```

5. **Run API server:**
   ```powershell
   uvicorn app.main:app --reload
   ```
   Open interactive API docs at `http://localhost:8000/docs`.

6. **Run tests:**
   ```powershell
   pytest
   ```
