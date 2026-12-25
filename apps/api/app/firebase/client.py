import os
from functools import lru_cache

import firebase_admin
from firebase_admin import auth, credentials, firestore
from google.auth.credentials import AnonymousCredentials
from google.cloud.firestore_v1 import Client as FirestoreClient

from app.core.config import Settings, get_settings


def _configure_emulator_env(settings: Settings) -> None:
    """Propagate configured emulator hosts so firebase-admin talks to local emulators."""
    if settings.firebase_auth_emulator_host:
        os.environ.setdefault("FIREBASE_AUTH_EMULATOR_HOST", settings.firebase_auth_emulator_host)
    if settings.firestore_emulator_host:
        os.environ.setdefault("FIRESTORE_EMULATOR_HOST", settings.firestore_emulator_host)
    if settings.firebase_storage_emulator_host:
        os.environ.setdefault(
            "FIREBASE_STORAGE_EMULATOR_HOST", settings.firebase_storage_emulator_host
        )


@lru_cache(maxsize=1)
def get_firebase_app() -> firebase_admin.App:
    settings = get_settings()
    _configure_emulator_env(settings)

    if firebase_admin._apps:
        return firebase_admin.get_app()

    options: dict[str, str] = {"projectId": settings.effective_firebase_project_id}
    if settings.firebase_storage_bucket:
        options["storageBucket"] = settings.firebase_storage_bucket

    if settings.using_emulators:
        return firebase_admin.initialize_app(options=options)

    if settings.google_application_credentials:
        cred = credentials.Certificate(settings.google_application_credentials)
        return firebase_admin.initialize_app(cred, options=options)

    return firebase_admin.initialize_app(options=options)


@lru_cache(maxsize=1)
def get_firestore_client() -> FirestoreClient:
    settings = get_settings()
    _configure_emulator_env(settings)

    # Local Firestore Emulator requires AnonymousCredentials so google-auth does not look for ADC.
    if settings.using_emulators:
        return FirestoreClient(
            project=settings.effective_firebase_project_id,
            credentials=AnonymousCredentials(),
        )

    app = get_firebase_app()
    return firestore.client(app=app, database_id=settings.firestore_database_id)


def verify_id_token(token: str) -> dict:
    app = get_firebase_app()
    # Verify signature, issuer, audience, and expiry cryptographically via Google public certs.
    # Avoids requiring firebaseauth.users.get Admin IAM on Starter Tier Cloud Run runtimes.
    return auth.verify_id_token(token, app=app, check_revoked=False)


def delete_auth_user(uid: str) -> None:
    app = get_firebase_app()
    try:
        auth.delete_user(uid, app=app)
    except auth.UserNotFoundError:
        return
