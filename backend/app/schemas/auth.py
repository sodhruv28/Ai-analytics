from uuid import UUID

from pydantic import BaseModel, EmailStr, Field

from app.models.workspace import WorkspaceRole, WorkspaceType


class RegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=200)
    password: str = Field(min_length=8, max_length=128)
    workspace_name: str = Field(min_length=2, max_length=200)
    workspace_type: WorkspaceType = WorkspaceType.COMPANY


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    workspace_id: UUID


class UserResponse(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    workspace_id: UUID
    workspace_name: str
    workspace_type: WorkspaceType
    role: WorkspaceRole


class WorkspaceResponse(BaseModel):
    id: UUID
    name: str
    slug: str
    workspace_type: WorkspaceType
    is_active: bool


class AddMemberRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=200)
    password: str = Field(min_length=8, max_length=128)
    role: WorkspaceRole = WorkspaceRole.VIEWER
