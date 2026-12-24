from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient

ALLOWED_VOICE_TOOLS = frozenset(
    {
        "get_current_topic",
        "search_saved_notes",
        "get_student_weak_topics",
        "save_bookmark",
        "get_revision_tasks",
    }
)


def execute_voice_tool(
    *,
    tool_name: str,
    arguments: dict[str, Any],
    owner_id: str,
    session: dict[str, Any],
    db: FirestoreClient,
) -> dict[str, Any]:
    """Backend-controlled, user-scoped tool executor for Gemini Live function calls.

    The AI model NEVER queries Firestore directly. Only allowlisted tools are executed,
    and every read/write is locked strictly to the verified authenticated owner_id.
    """
    if tool_name not in ALLOWED_VOICE_TOOLS:
        raise ValueError(f"Tool '{tool_name}' is not allowed.")

    if tool_name == "get_current_topic":
        return {
            "examId": session.get("examId"),
            "syllabusId": session.get("syllabusId", ""),
            "topicId": session.get("topicId", ""),
            "topicTitle": session.get("topicTitle", ""),
            "language": session.get("language", "en"),
        }

    if tool_name == "search_saved_notes":
        query_text = str(arguments.get("query", "")).strip().lower()[:120]
        notes = db.collection("generatedNotes").where("ownerId", "==", owner_id).limit(20).stream()
        matches = []
        for snap in notes:
            data = snap.to_dict() or {}
            if (
                not query_text
                or query_text in data.get("topicTitle", "").lower()
                or query_text in data.get("content", "").lower()
            ):
                matches.append(
                    {
                        "id": data.get("id", snap.id),
                        "topicTitle": data.get("topicTitle", ""),
                        "kind": data.get("kind", ""),
                        "excerpt": str(data.get("content", ""))[:220],
                    }
                )
        return {"notes": matches[:5]}

    if tool_name == "get_student_weak_topics":
        docs = db.collection("users").document(owner_id).collection("progress").limit(50).stream()
        weak = []
        for snap in docs:
            d = snap.to_dict() or {}
            if float(d.get("accuracyPercent", 100)) < 60:
                weak.append(
                    {
                        "topicId": d.get("id", snap.id),
                        "topicTitle": d.get("topicTitle", ""),
                        "accuracyPercent": float(d.get("accuracyPercent", 0)),
                    }
                )
        return {"weakTopics": weak[:10]}

    if tool_name == "save_bookmark":
        title = str(arguments.get("title", "")).strip()[:140]
        if not title:
            raise ValueError("Bookmark title is required.")
        note = str(arguments.get("note", "")).strip()[:400]
        bm_ref = db.collection("users").document(owner_id).collection("bookmarks").document()
        bm_ref.set(
            {
                "id": bm_ref.id,
                "ownerId": owner_id,
                "title": title,
                "note": note,
                "topicId": session.get("topicId", ""),
                "createdAt": firestore.SERVER_TIMESTAMP,
            }
        )
        return {"saved": True, "bookmarkId": bm_ref.id, "title": title}

    # get_revision_tasks
    tasks = db.collection("users").document(owner_id).collection("revisionTasks").limit(10).stream()
    return {
        "tasks": [
            {
                "id": (d := s.to_dict() or {}).get("id", s.id),
                "title": d.get("title", ""),
                "dueDate": d.get("dueDate", ""),
                "status": d.get("status", "pending"),
            }
            for s in tasks
        ]
    }
