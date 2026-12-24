import os
import re
from abc import ABC, abstractmethod
from functools import lru_cache

from google.auth.credentials import AnonymousCredentials
from google.cloud import storage

from app.core.config import get_settings

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(filename: str) -> str:
    base = os.path.basename(filename or "syllabus.txt").strip()
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    return cleaned[:120] or "syllabus.bin"


class StorageService(ABC):
    @abstractmethod
    def upload_bytes(self, *, path: str, data: bytes, content_type: str) -> str:
        raise NotImplementedError

    @abstractmethod
    def download_bytes(self, *, path: str) -> bytes:
        raise NotImplementedError

    @abstractmethod
    def delete_object(self, *, path: str) -> None:
        raise NotImplementedError


class FirebaseStorageService(StorageService):
    def __init__(self, client: storage.Client, bucket_name: str) -> None:
        self._client = client
        self._bucket_name = bucket_name

    def _bucket(self) -> storage.Bucket:
        return self._client.bucket(self._bucket_name)

    def upload_bytes(self, *, path: str, data: bytes, content_type: str) -> str:
        blob = self._bucket().blob(path)
        blob.upload_from_string(data, content_type=content_type)
        return path

    def download_bytes(self, *, path: str) -> bytes:
        blob = self._bucket().blob(path)
        return blob.download_as_bytes()

    def delete_object(self, *, path: str) -> None:
        blob = self._bucket().blob(path)
        if blob.exists():
            blob.delete()


@lru_cache(maxsize=1)
def get_storage_service() -> StorageService:
    settings = get_settings()
    bucket_name = settings.firebase_storage_bucket or (
        f"{settings.effective_firebase_project_id}.appspot.com"
        if settings.effective_firebase_project_id
        else "demo-prepai.appspot.com"
    )

    if settings.using_emulators:
        emulator_host = settings.firebase_storage_emulator_host or "127.0.0.1:9199"
        endpoint = emulator_host if emulator_host.startswith("http") else f"http://{emulator_host}"
        os.environ.setdefault("STORAGE_EMULATOR_HOST", endpoint)
        client = storage.Client(
            project=settings.effective_firebase_project_id,
            credentials=AnonymousCredentials(),
            client_options={"api_endpoint": endpoint},
        )
        return FirebaseStorageService(client=client, bucket_name=bucket_name)

    client = storage.Client(project=settings.effective_firebase_project_id or None)
    return FirebaseStorageService(client=client, bucket_name=bucket_name)
