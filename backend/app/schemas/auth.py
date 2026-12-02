import re
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.models.workspace import WorkspaceRole, WorkspaceType

DEFAULT_BRAND_COLOR = "#004B47"
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
DATA_IMAGE_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$")


class WorkspaceBranding(BaseModel):
    brand_name: str | None = Field(default=None, max_length=120)
    logo_data_url: str | None = Field(default=None, max_length=700_000)
    primary_color: str = DEFAULT_BRAND_COLOR

    @field_validator("primary_color")
    @classmethod
    def _validate_hex_color(cls, value: str) -> str:
        cleaned = value.strip()
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError("primary_color must be a #RRGGBB hex color")
        return cleaned.upper()

    @field_validator("logo_data_url")
    @classmethod
    def _validate_logo_data_url(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        cleaned = value.strip()
        if not DATA_IMAGE_RE.match(cleaned):
            raise ValueError("logo_data_url must be a PNG, JPEG, WebP, or GIF base64 data URL")
        return cleaned


class UpdateBrandingRequest(BaseModel):
    brand_name: str | None = Field(default=None, max_length=120)
    logo_data_url: str | None = Field(default=None, max_length=700_000)
    primary_color: str = DEFAULT_BRAND_COLOR

    @field_validator("primary_color")
    @classmethod
    def _validate_hex_color(cls, value: str) -> str:
        cleaned = value.strip()
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError("primary_color must be a #RRGGBB hex color")
        return cleaned.upper()

    @field_validator("logo_data_url")
    @classmethod
    def _validate_logo_data_url(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        cleaned = value.strip()
        if not DATA_IMAGE_RE.match(cleaned):
            raise ValueError("logo_data_url must be a PNG, JPEG, WebP, or GIF base64 data URL")
        return cleaned


def extract_workspace_branding(settings_json: dict | None) -> WorkspaceBranding:
    """Safely extract validated WorkspaceBranding from Workspace.settings_json."""
    raw = (settings_json or {}).get("branding")
    if isinstance(raw, dict):
        try:
            return WorkspaceBranding.model_validate(raw)
        except ValueError:
            pass
    return WorkspaceBranding()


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
    branding: WorkspaceBranding = Field(default_factory=WorkspaceBranding)


class WorkspaceResponse(BaseModel):
    id: UUID
    name: str
    slug: str
    workspace_type: WorkspaceType
    is_active: bool
    branding: WorkspaceBranding = Field(default_factory=WorkspaceBranding)


class AddMemberRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=200)
    password: str = Field(min_length=8, max_length=128)
    role: WorkspaceRole = WorkspaceRole.VIEWER
