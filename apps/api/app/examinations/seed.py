"""Seed reference competitive examination templates into Firestore (local emulator or dev)."""

from app.firebase.client import get_firestore_client
from app.firestore.exam_repo import FirestoreExamRepository


def main() -> None:
    repo = FirestoreExamRepository(get_firestore_client())
    created = repo.seed_reference_exams()
    print(f"Seeded {created} reference examination template(s).")


if __name__ == "__main__":
    main()
