import logging
from dataclasses import dataclass

from fastapi import Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth as fb_auth

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.firebase.client import verify_id_token

logger = logging.getLogger(__name__)
bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthenticatedUser:
    uid: str
    email: str | None = None
    display_name: str | None = None
    email_verified: bool = False


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedUser:
    """Verify Firebase ID token (works identically against Auth Emulator and live Firebase)."""
    if credentials is None or not credentials.credentials.strip():
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="AUTH_REQUIRED",
            message="Missing Authorization Bearer token.",
        )

    if not settings.auth_configured:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="AUTH_NOT_CONFIGURED",
            message="Firebase authentication is not configured.",
        )

    try:
        decoded = verify_id_token(credentials.credentials.strip())
    except fb_auth.ExpiredIdTokenError as exc:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="TOKEN_EXPIRED",
            message="Authentication token has expired. Please sign in again.",
        ) from exc
    except Exception as exc:
        logger.warning("Firebase ID token verification failed: %s: %s", type(exc).__name__, exc)
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_TOKEN",
            message="Invalid or unverifiable authentication token.",
        ) from exc

    uid = decoded.get("uid") or decoded.get("sub")
    if not uid:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_TOKEN",
            message="Token did not contain a verified user identifier.",
        )

    return AuthenticatedUser(
        uid=str(uid),
        email=decoded.get("email"),
        display_name=decoded.get("name"),
        email_verified=bool(decoded.get("email_verified", False)),
    )
