from collections import defaultdict
from typing import Any


def _is_unattempted(response: Any) -> bool:
    if response is None:
        return True
    if isinstance(response, str):
        return response.strip() == ""
    if isinstance(response, list):
        return len(response) == 0
    return False


def _grade_single(question: dict[str, Any], user_answer: Any) -> bool:
    q_type = question.get("questionType", "single_mcq")
    expected = question.get("correctAnswer")

    if q_type == "multi_mcq":
        if not isinstance(user_answer, list) or not isinstance(expected, list):
            return False
        got = {str(x).strip().lower() for x in user_answer if str(x).strip()}
        exp = {str(x).strip().lower() for x in expected if str(x).strip()}
        return bool(exp) and got == exp

    if q_type == "numerical":
        try:
            got_num = float(str(user_answer).strip().replace(",", ""))
            exp_num = float(str(expected).strip().replace(",", ""))
            return abs(got_num - exp_num) <= 1e-2
        except ValueError:
            return False

    if q_type in ("single_mcq", "true_false", "fill_blank", "match"):
        return str(user_answer).strip().lower() == str(expected).strip().lower()

    # For short_answer / descriptive, exact normalized match (AI rubric grading added in Phase 6+)
    return str(user_answer).strip().lower() == str(expected).strip().lower()


def score_quiz_submission(
    *,
    questions: list[dict[str, Any]],
    answers: dict[str, Any],
    time_spent_seconds: int,
    negative_marking_enabled: bool = True,
) -> dict[str, Any]:
    """Compute authoritative server-side quiz score, breakdowns, and weak areas."""
    total_score = 0.0
    max_score = 0.0
    correct_count = 0
    incorrect_count = 0
    unattempted_count = 0

    subject_stats: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "correct": 0,
            "incorrect": 0,
            "unattempted": 0,
            "total": 0,
            "score": 0.0,
            "max": 0.0,
        }
    )
    topic_stats: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "topicId": "",
            "topicTitle": "",
            "subjectName": "",
            "correct": 0,
            "incorrect": 0,
            "unattempted": 0,
            "total": 0,
            "score": 0.0,
            "max": 0.0,
        }
    )
    graded_responses: list[dict[str, Any]] = []

    for q in questions:
        qid = q["id"]
        marks = float(q.get("marks", 1.0))
        neg = float(q.get("negativeMarks", 0.0)) if negative_marking_enabled else 0.0
        subj = q.get("subjectName", "General")
        tid = q.get("topicId", "")
        t_title = q.get("topicTitle", "General")
        max_score += marks

        user_ans = answers.get(qid)
        s_bucket = subject_stats[subj]
        t_bucket = topic_stats[tid or t_title]
        t_bucket["topicId"] = tid
        t_bucket["topicTitle"] = t_title
        t_bucket["subjectName"] = subj
        s_bucket["total"] += 1
        t_bucket["total"] += 1
        s_bucket["max"] += marks
        t_bucket["max"] += marks

        if _is_unattempted(user_ans):
            outcome = "unattempted"
            delta = 0.0
            unattempted_count += 1
            s_bucket["unattempted"] += 1
            t_bucket["unattempted"] += 1
        elif _grade_single(q, user_ans):
            outcome = "correct"
            delta = marks
            correct_count += 1
            s_bucket["correct"] += 1
            t_bucket["correct"] += 1
        else:
            outcome = "incorrect"
            delta = -neg
            incorrect_count += 1
            s_bucket["incorrect"] += 1
            t_bucket["incorrect"] += 1

        total_score += delta
        s_bucket["score"] += delta
        t_bucket["score"] += delta

        graded_responses.append(
            {
                "questionId": qid,
                "questionText": q["questionText"],
                "questionType": q["questionType"],
                "options": q.get("options", []),
                "userAnswer": user_ans,
                "correctAnswer": q["correctAnswer"],
                "explanation": q["explanation"],
                "outcome": outcome,
                "marksAwarded": round(delta, 2),
                "subjectName": subj,
                "topicId": tid,
                "topicTitle": t_title,
            }
        )

    attempted = correct_count + incorrect_count
    accuracy = round((correct_count / attempted) * 100, 1) if attempted > 0 else 0.0

    subject_breakdown = [
        {
            "subjectName": name,
            "correct": d["correct"],
            "incorrect": d["incorrect"],
            "unattempted": d["unattempted"],
            "total": d["total"],
            "score": round(d["score"], 2),
            "maxScore": round(d["max"], 2),
            "accuracyPercent": round((d["correct"] / (d["correct"] + d["incorrect"])) * 100, 1)
            if (d["correct"] + d["incorrect"]) > 0
            else 0.0,
        }
        for name, d in sorted(subject_stats.items())
    ]

    topic_breakdown = []
    weak_areas: list[dict[str, Any]] = []
    for d in topic_stats.values():
        t_attempted = d["correct"] + d["incorrect"]
        t_acc = round((d["correct"] / t_attempted) * 100, 1) if t_attempted > 0 else 0.0
        entry = {
            "topicId": d["topicId"],
            "topicTitle": d["topicTitle"],
            "subjectName": d["subjectName"],
            "correct": d["correct"],
            "incorrect": d["incorrect"],
            "unattempted": d["unattempted"],
            "total": d["total"],
            "score": round(d["score"], 2),
            "maxScore": round(d["max"], 2),
            "accuracyPercent": t_acc,
        }
        topic_breakdown.append(entry)
        if t_acc < 60.0 or d["incorrect"] > d["correct"]:
            weak_areas.append(entry)

    next_steps: list[str] = []
    if weak_areas:
        names = ", ".join(w["topicTitle"] for w in weak_areas[:3])
        next_steps.append(f"Revise weak topics first: {names}.")
    if unattempted_count > 0:
        next_steps.append(
            f"Practice pacing: {unattempted_count} question(s) were left unattempted."
        )
    if incorrect_count > 0 and negative_marking_enabled:
        next_steps.append(
            "Avoid low-confidence guesses where negative marking reduces your total score."
        )
    if not next_steps:
        next_steps.append("Strong performance! Move up one difficulty level or take a full mock.")

    return {
        "totalScore": round(total_score, 2),
        "maxScore": round(max_score, 2),
        "correctCount": correct_count,
        "incorrectCount": incorrect_count,
        "unattemptedCount": unattempted_count,
        "accuracyPercent": accuracy,
        "timeSpentSeconds": max(0, int(time_spent_seconds)),
        "subjectBreakdown": subject_breakdown,
        "topicBreakdown": topic_breakdown,
        "weakAreas": weak_areas,
        "suggestedNextSteps": next_steps,
        "responses": graded_responses,
    }
