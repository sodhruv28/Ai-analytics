from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_admin
from app.core.security import hash_password
from app.db.session import get_db
from app.models.workspace import AuditLog, User, WorkspaceMember
from app.schemas.auth import (
    AddMemberRequest,
    UpdateBrandingRequest,
    WorkspaceBranding,
    WorkspaceResponse,
    extract_workspace_branding,
)

router = APIRouter(prefix="/workspaces", tags=["Workspaces"])


@router.get("/current", response_model=WorkspaceResponse)
async def get_current_workspace(ctx: AuthContext = Depends(get_auth_context)):
    return WorkspaceResponse(
        id=ctx.workspace.id,
        name=ctx.workspace.name,
        slug=ctx.workspace.slug,
        workspace_type=ctx.workspace.workspace_type,
        is_active=ctx.workspace.is_active,
        branding=extract_workspace_branding(ctx.workspace.settings_json),
    )


@router.patch("/branding", response_model=WorkspaceBranding)
async def update_workspace_branding(
    payload: UpdateBrandingRequest,
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Update workspace logo, brand name, and primary accent color derived from the logo."""
    branding = WorkspaceBranding(
        brand_name=payload.brand_name.strip() if payload.brand_name else None,
        logo_data_url=payload.logo_data_url,
        primary_color=payload.primary_color,
    )
    current_settings = dict(ctx.workspace.settings_json or {})
    current_settings["branding"] = branding.model_dump()
    ctx.workspace.settings_json = current_settings

    db.add(
        AuditLog(
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            action="workspace.branding_updated",
            resource_type="workspace",
            resource_id=str(ctx.workspace.id),
            details={
                "brand_name": branding.brand_name,
                "primary_color": branding.primary_color,
                "has_logo": bool(branding.logo_data_url),
            },
        )
    )
    await db.commit()
    return branding


@router.delete("/branding", response_model=WorkspaceBranding)
async def reset_workspace_branding(
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Reset workspace branding back to default Founders Key logo and colors."""
    current_settings = dict(ctx.workspace.settings_json or {})
    current_settings.pop("branding", None)
    ctx.workspace.settings_json = current_settings

    db.add(
        AuditLog(
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            action="workspace.branding_reset",
            resource_type="workspace",
            resource_id=str(ctx.workspace.id),
            details={},
        )
    )
    await db.commit()
    return WorkspaceBranding()


@router.get("/members")
async def list_members(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(User.id, User.email, User.full_name, WorkspaceMember.role)
            .join(WorkspaceMember, WorkspaceMember.user_id == User.id)
            .where(WorkspaceMember.workspace_id == ctx.workspace.id)
        )
    ).all()
    return [
        {"user_id": str(r[0]), "email": r[1], "full_name": r[2], "role": r[3].value}
        for r in rows
    ]


@router.post("/members", status_code=status.HTTP_201_CREATED)
async def add_member(
    payload: AddMemberRequest,
    ctx: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Allow an internal admin to add a team member without enabling public registration."""
    email = payload.email.lower()
    user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if user is None:
        user = User(
            email=email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
        )
        db.add(user)
        await db.flush()
    else:
        existing_member = (
            await db.execute(
                select(WorkspaceMember).where(
                    WorkspaceMember.workspace_id == ctx.workspace.id,
                    WorkspaceMember.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if existing_member is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="User already a member")

    membership = WorkspaceMember(
        workspace_id=ctx.workspace.id,
        user_id=user.id,
        role=payload.role,
    )
    db.add(membership)
    await db.commit()
    return {
        "user_id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "role": membership.role.value,
    }
