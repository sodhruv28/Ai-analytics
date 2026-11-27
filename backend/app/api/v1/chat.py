from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context
from app.db.base import utc_now
from app.db.session import get_db
from app.models.chat import ChatMessage, ChatRole, ChatSession
from app.schemas.excel_chat import ChatAskRequest, ChatAskResponse, ChatMessageResponse
from app.services.ai_service import WorkspaceToolExecutor, get_llm_provider

router = APIRouter(prefix="/chat", tags=["AI Assistant"])


@router.get("/sessions")
async def list_sessions(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    sessions = (
        await db.execute(
            select(ChatSession)
            .where(ChatSession.workspace_id == ctx.workspace.id)
            .order_by(ChatSession.updated_at.desc())
        )
    ).scalars().all()
    return [
        {"id": str(s.id), "title": s.title, "created_at": s.created_at.isoformat()}
        for s in sessions
    ]


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageResponse])
async def get_session_messages(
    session_id: UUID,
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    session = (
        await db.execute(
            select(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.workspace_id == ctx.workspace.id,
            )
        )
    ).scalar_one_or_none()
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    messages = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session.id, ChatMessage.workspace_id == ctx.workspace.id)
            .order_by(ChatMessage.created_at.asc(), ChatMessage.role.desc())
        )
    ).scalars().all()
    return [
        ChatMessageResponse(
            id=m.id,
            role=m.role.value,
            content=m.content,
            tool_calls=m.tool_calls,
            chart_spec=m.chart_spec,
            created_at=m.created_at,
        )
        for m in messages
    ]


@router.post("/ask", response_model=ChatAskResponse)
async def ask_assistant(
    payload: ChatAskRequest,
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    history: list[dict[str, str]] = []
    if payload.session_id is not None:
        session = (
            await db.execute(
                select(ChatSession).where(
                    ChatSession.id == payload.session_id,
                    ChatSession.workspace_id == ctx.workspace.id,
                )
            )
        ).scalar_one_or_none()
        if session is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

        prior_rows = (
            await db.execute(
                select(ChatMessage)
                .where(ChatMessage.session_id == session.id, ChatMessage.workspace_id == ctx.workspace.id)
                .order_by(ChatMessage.created_at.desc(), ChatMessage.role.asc())
                .limit(12)
            )
        ).scalars().all()
        history = [
            {"role": m.role.value, "content": m.content}
            for m in reversed(prior_rows)
        ]
    else:
        session = ChatSession(
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            title=payload.question.strip()[:80],
        )
        db.add(session)
        await db.flush()

    question = payload.question.strip()
    user_msg = ChatMessage(
        session_id=session.id,
        workspace_id=ctx.workspace.id,
        role=ChatRole.USER,
        content=question,
    )
    db.add(user_msg)

    executor = WorkspaceToolExecutor(db=db, workspace_id=ctx.workspace.id)
    provider = get_llm_provider()
    result = await provider.generate_grounded_answer(question, executor, history=history)

    assistant_msg = ChatMessage(
        session_id=session.id,
        workspace_id=ctx.workspace.id,
        role=ChatRole.ASSISTANT,
        content=result["answer"],
        tool_calls=result["tool_calls"],
        chart_spec=result.get("chart_spec"),
    )
    session.updated_at = utc_now()
    db.add(assistant_msg)
    await db.commit()

    return ChatAskResponse(
        session_id=session.id,
        answer=result["answer"],
        tool_calls=result["tool_calls"],
        chart_spec=result.get("chart_spec"),
    )
