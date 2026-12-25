"use client";

import { useEffect, useState } from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import {
  getSessionGeminiKey,
  setSessionGeminiKey,
  studioRequest,
} from "@/lib/studio-api";

export function AiKeyBar() {
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [savedKey, setSavedKey] = useState("");
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setSavedKey(getSessionGeminiKey());
    studioRequest<{ serverAiConfigured: boolean }>("/status")
      .then((res) => setServerReady(res.serverAiConfigured))
      .catch(() => setServerReady(false));
  }, []);

  const ready = serverReady === true || Boolean(savedKey);

  return (
    <div className="surface-subtle flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 text-[12.5px]">
        {ready ? (
          <>
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--success)]" />
            <span className="font-medium text-[var(--ink)]">
              {serverReady
                ? "Server AI Ready"
                : "Session Gemini Key Active (browser tab only, never stored on server)"}
            </span>
          </>
        ) : (
          <>
            <KeyRound className="h-4 w-4 shrink-0 text-[var(--warning)]" />
            <span className="text-[var(--ink-secondary)]">
              AI Key needed on Starter Tier — paste your Google AI Studio key for this browser tab
              only.
            </span>
          </>
        )}
      </div>

      {!open ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(savedKey);
              setOpen(true);
            }}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
          >
            {savedKey ? "Update Session Key" : "Add Session AI Key"}
          </button>
          {savedKey && (
            <button
              type="button"
              onClick={() => {
                setSessionGeminiKey("");
                setSavedKey("");
              }}
              className="rounded-md px-2 py-1 text-[12px] text-[var(--ink-muted)] hover:text-[var(--warning)]"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            placeholder="AIza..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-52 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[12px] text-[var(--ink)]"
          />
          <button
            type="button"
            onClick={() => {
              setSessionGeminiKey(draft);
              setSavedKey(draft.trim());
              setOpen(false);
            }}
            className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            Use Key
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
