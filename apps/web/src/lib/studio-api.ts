"use client";

import { getFirebaseAuth } from "./firebase";

const KEY_STORAGE = "prepai_session_gemini_key";

export function getSessionGeminiKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setSessionGeminiKey(value: string): void {
  if (typeof window === "undefined") return;
  try {
    const cleaned = value.trim();
    if (cleaned) {
      window.sessionStorage.setItem(KEY_STORAGE, cleaned);
    } else {
      window.sessionStorage.removeItem(KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

export async function studioRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const auth = getFirebaseAuth();
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (!headers.has("Content-Type") && options.body && !isFormData) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const byok = getSessionGeminiKey();
  if (byok) {
    headers.set("X-Gemini-Api-Key", byok);
  }

  const res = await fetch(`/backend/api/v1/studio${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      message = body?.error?.message || body?.detail || message;
    } catch {
      // ignore non-JSON
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const NOTE_SECTIONS: Array<{ key: string; label: string }> = [
  { key: "introduction", label: "Introduction" },
  { key: "basicConcepts", label: "Basic Concepts" },
  { key: "detailedExplanation", label: "Detailed Explanation" },
  { key: "importantDefinitions", label: "Important Definitions" },
  { key: "technicalTerminology", label: "Technical Terminology" },
  { key: "workingPrinciples", label: "Working Principles" },
  { key: "classificationAndTypes", label: "Classification & Types" },
  { key: "featuresAndCharacteristics", label: "Features & Characteristics" },
  { key: "advantagesAndDisadvantages", label: "Advantages & Disadvantages" },
  { key: "applicationsAndExamples", label: "Applications & Examples" },
  { key: "differencesAndComparisons", label: "Differences & Comparisons" },
  { key: "diagramsTablesFlowcharts", label: "Diagrams, Tables & Flowcharts" },
  { key: "examFacts", label: "High-Yield Exam Facts" },
  { key: "commonlyConfusedConcepts", label: "Commonly Confused Concepts" },
  { key: "examKeyPoints", label: "Exam Key Points" },
  { key: "quickRevisionSummary", label: "Quick Revision Summary" },
];

export const QUESTION_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "single_mcq", label: "Single Choice MCQ" },
  { value: "multi_correct", label: "Multi-Correct" },
  { value: "true_false", label: "True / False" },
  { value: "assertion_reason", label: "Assertion-Reason" },
  { value: "statement", label: "Statement-Based" },
  { value: "match", label: "Match the Following" },
  { value: "sequence", label: "Chronological / Sequence" },
  { value: "numerical", label: "Numerical" },
  { value: "scenario", label: "Scenario / Case" },
  { value: "application", label: "Application-Based" },
];
