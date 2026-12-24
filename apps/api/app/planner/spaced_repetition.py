from datetime import UTC, date, datetime, timedelta
from typing import Any


def compute_next_review(
    *,
    quality: int,
    previous_interval_days: int = 1,
    previous_ease_factor: float = 2.5,
    repetitions: int = 0,
    today: date | None = None,
) -> dict[str, Any]:
    """SM-2 spaced repetition interval calculation.

    quality: 1 (forgot) .. 5 (effortless recall).
    """
    q = max(1, min(5, int(quality)))
    ref_day = today or datetime.now(UTC).date()

    if q < 3:
        new_reps = 0
        new_interval = 1
    else:
        new_reps = repetitions + 1
        if new_reps == 1:
            new_interval = 1
        elif new_reps == 2:
            new_interval = 6
        else:
            new_interval = max(1, round(previous_interval_days * previous_ease_factor))

    new_ef = previous_ease_factor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    new_ef = round(max(1.3, min(3.0, new_ef)), 2)
    next_due = (ref_day + timedelta(days=new_interval)).isoformat()

    return {
        "repetitions": new_reps,
        "intervalDays": new_interval,
        "easeFactor": new_ef,
        "dueDate": next_due,
        "lastQuality": q,
    }


def build_analytics_summary(
    *,
    attempts: list[dict[str, Any]],
    syllabuses: list[dict[str, Any]],
    revision_tasks: list[dict[str, Any]],
    voice_sessions: list[dict[str, Any]],
) -> dict[str, Any]:
    """Aggregates strictly real user data into analytics without fabricated metrics."""
    if not attempts and not syllabuses and not revision_tasks and not voice_sessions:
        return {
            "hasData": False,
            "totalAttempts": 0,
            "averageAccuracyPercent": None,
            "totalTimeSpentSeconds": 0,
            "syllabusesCount": 0,
            "pendingRevisionsCount": 0,
            "completedRevisionsCount": 0,
            "voiceSessionsCount": 0,
            "weakTopics": [],
            "subjectPerformance": [],
            "accuracyTrend": [],
        }

    total_attempts = len(attempts)
    avg_acc: float | None = None
    total_time = 0
    subject_stats: dict[str, dict[str, Any]] = {}
    topic_stats: dict[str, dict[str, Any]] = {}
    trend: list[dict[str, Any]] = []

    if total_attempts > 0:
        avg_acc = round(
            sum(float(a.get("accuracyPercent", 0)) for a in attempts) / total_attempts, 1
        )
        for att in attempts:
            total_time += int(att.get("timeSpentSeconds", 0) or 0)
            trend.append(
                {
                    "attemptId": att.get("id", ""),
                    "quizTitle": att.get("quizTitle", "Quiz"),
                    "accuracyPercent": float(att.get("accuracyPercent", 0)),
                    "totalScore": float(att.get("totalScore", 0)),
                    "maxScore": float(att.get("maxScore", 0)),
                    "createdAt": str(att.get("createdAt", "")),
                }
            )
            for sb in att.get("subjectBreakdown", []) or []:
                sname = sb.get("subjectName") or "General"
                entry = subject_stats.setdefault(
                    sname, {"subjectName": sname, "correct": 0, "total": 0}
                )
                entry["correct"] += int(sb.get("correct", 0) or 0)
                entry["total"] += int(sb.get("total", 0) or 0)

            for tb in att.get("topicBreakdown", []) or []:
                tid = tb.get("topicId") or tb.get("topicTitle") or "topic"
                entry = topic_stats.setdefault(
                    tid,
                    {
                        "topicId": tb.get("topicId", ""),
                        "topicTitle": tb.get("topicTitle", "Topic"),
                        "subjectName": tb.get("subjectName", "General"),
                        "correct": 0,
                        "total": 0,
                    },
                )
                entry["correct"] += int(tb.get("correct", 0) or 0)
                entry["total"] += int(tb.get("total", 0) or 0)

    subject_perf = []
    for s in subject_stats.values():
        acc = round((s["correct"] / s["total"]) * 100, 1) if s["total"] > 0 else 0.0
        subject_perf.append(
            {
                "subjectName": s["subjectName"],
                "correct": s["correct"],
                "total": s["total"],
                "accuracyPercent": acc,
            }
        )
    subject_perf.sort(key=lambda x: x["accuracyPercent"])

    weak_topics = []
    for t in topic_stats.values():
        if t["total"] <= 0:
            continue
        acc = round((t["correct"] / t["total"]) * 100, 1)
        if acc < 65.0:
            weak_topics.append(
                {
                    "topicId": t["topicId"],
                    "topicTitle": t["topicTitle"],
                    "subjectName": t["subjectName"],
                    "correct": t["correct"],
                    "total": t["total"],
                    "accuracyPercent": acc,
                }
            )
    weak_topics.sort(key=lambda x: x["accuracyPercent"])

    pending_rev = sum(1 for r in revision_tasks if r.get("status") != "completed")
    completed_rev = sum(1 for r in revision_tasks if r.get("status") == "completed")

    return {
        "hasData": True,
        "totalAttempts": total_attempts,
        "averageAccuracyPercent": avg_acc,
        "totalTimeSpentSeconds": total_time,
        "syllabusesCount": len(syllabuses),
        "pendingRevisionsCount": pending_rev,
        "completedRevisionsCount": completed_rev,
        "voiceSessionsCount": len(voice_sessions),
        "weakTopics": weak_topics[:10],
        "subjectPerformance": subject_perf,
        "accuracyTrend": list(reversed(trend[:15])),
    }


def build_study_plan_schedule(
    *,
    topics: list[dict[str, Any]],
    weak_topic_ids: set[str],
    days: int = 7,
    daily_study_minutes: int = 120,
    start_date: date | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Builds a grounded multi-day study schedule and SM-2 tasks from real syllabus topics."""
    if not topics:
        return [], []

    ref_day = start_date or datetime.now(UTC).date()
    num_days = max(1, min(30, int(days)))

    # Prioritize weak topics first, then lowest completionPercent
    prioritized = sorted(
        topics,
        key=lambda t: (
            0 if t.get("id") in weak_topic_ids else 1,
            int(t.get("completionPercent", 0) or 0),
        ),
    )

    schedule: list[dict[str, Any]] = []
    revision_tasks: list[dict[str, Any]] = []
    seen_rev_topics: set[str] = set()

    for day_idx in range(num_days):
        day_date = (ref_day + timedelta(days=day_idx)).isoformat()
        # Assign 2 topics per day (cycling if fewer topics than days*2)
        day_items: list[dict[str, Any]] = []
        slots = 2 if len(prioritized) >= 2 else 1
        per_slot_min = max(25, daily_study_minutes // slots)

        for slot in range(slots):
            topic = prioritized[(day_idx * slots + slot) % len(prioritized)]
            is_weak = topic.get("id") in weak_topic_ids
            day_items.append(
                {
                    "topicId": topic.get("id", ""),
                    "topicTitle": topic.get("title", "Topic"),
                    "subjectName": topic.get("subjectName", ""),
                    "allocatedMinutes": per_slot_min,
                    "priority": "high" if is_weak else "normal",
                    "activity": "Weak-area drill & notes" if is_weak else "Concept study & quiz",
                }
            )
            tid = str(topic.get("id", ""))
            if tid and tid not in seen_rev_topics and len(revision_tasks) < 12:
                seen_rev_topics.add(tid)
                revision_tasks.append(
                    {
                        "topicId": tid,
                        "topicTitle": topic.get("title", "Topic"),
                        "subjectName": topic.get("subjectName", ""),
                        "dueDate": (ref_day + timedelta(days=day_idx + 1)).isoformat(),
                        "intervalDays": 1,
                        "easeFactor": 2.5,
                        "repetitions": 0,
                        "status": "pending",
                    }
                )

        schedule.append({"dayNumber": day_idx + 1, "date": day_date, "items": day_items})

    return schedule, revision_tasks
