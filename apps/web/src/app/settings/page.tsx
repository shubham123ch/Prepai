"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  LogIn,
  MailCheck,
  Save,
  Trash2,
} from "lucide-react";
import type { LanguageMode, UserProfile } from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function SettingsPage() {
  const router = useRouter();
  const { user, loading, sendVerificationEmail, signOutUser } = useAuth();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageMode>("en");
  const [targetExamId, setTargetExamId] = useState("");
  const [targetExamDate, setTargetExamDate] = useState("");
  const [dailyStudyMinutes, setDailyStudyMinutes] = useState(120);

  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    let active = true;
    setFetching(true);
    setError(null);
    prepAiClient
      .getMe()
      .then((data) => {
        if (!active) return;
        setProfile(data);
        setDisplayName(data.displayName);
        setPreferredLanguage(data.preferredLanguage);
        setTargetExamId(data.targetExamId ?? "");
        setTargetExamDate(data.targetExamDate ?? "");
        setDailyStudyMinutes(data.dailyStudyMinutes);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load profile.");
      })
      .finally(() => {
        if (active) setFetching(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setStatusMessage(null);

    try {
      const updated = await prepAiClient.updateMe({
        displayName: displayName.trim(),
        preferredLanguage,
        targetExamId: targetExamId.trim() || null,
        targetExamDate: targetExamDate || null,
        dailyStudyMinutes: Number(dailyStudyMinutes),
      });
      setProfile(updated);
      setStatusMessage("Profile saved successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyEmail = async () => {
    setError(null);
    setStatusMessage(null);
    try {
      await sendVerificationEmail();
      setStatusMessage("Verification email sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send verification email.");
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setError(null);
    try {
      await prepAiClient.deleteMe();
      await signOutUser();
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account deletion failed.");
      setDeleting(false);
    }
  };

  if (loading) {
    return <p className="text-[14px] text-[var(--ink-muted)]">Checking session...</p>;
  }

  if (!user) {
    return (
      <div className="surface-card max-w-xl space-y-4 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Sign in required</h1>
        <p className="text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
          Sign in or register to manage your study profile, preferred language, daily targets, and
          account data deletion settings.
        </p>
        <Link
          href="/auth"
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
        >
          <LogIn className="h-4 w-4" />
          <span>Go to Sign In</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">Profile &amp; Settings</h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Changes persist directly to your private account record.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#e7cba8] bg-[var(--warning-soft)] px-4 py-3 text-[13.5px] text-[var(--warning)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-[#b9dfc9] bg-[var(--success-soft)] px-4 py-3 text-[13.5px] text-[var(--success)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="surface-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <div className="text-[13px] font-semibold text-[var(--ink)]">{user.email}</div>
            <div className="text-[12px] text-[var(--ink-muted)]">
              {profile ? `Record v${profile.version}` : fetching ? "Loading profile..." : ""}
            </div>
          </div>
          {user.emailVerified ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-3 py-1 text-[12px] font-semibold text-[var(--success)]">
              <MailCheck className="h-3.5 w-3.5" />
              Email verified
            </span>
          ) : (
            <button
              type="button"
              onClick={handleVerifyEmail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              <MailCheck className="h-3.5 w-3.5" />
              Verify email
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="profile-name"
              className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
            >
              Display Name
            </label>
            <input
              id="profile-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="profile-language"
              className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
            >
              Preferred Study Language
            </label>
            <select
              id="profile-language"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value as LanguageMode)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)]"
            >
              <option value="en">English</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="profile-exam"
              className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
            >
              Target Examination
            </label>
            <input
              id="profile-exam"
              type="text"
              value={targetExamId}
              onChange={(e) => setTargetExamId(e.target.value)}
              placeholder="e.g., SSC CGL, IBPS PO, RRB NTPC"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="profile-date"
              className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
            >
              Target Exam Date
            </label>
            <input
              id="profile-date"
              type="date"
              value={targetExamDate}
              onChange={(e) => setTargetExamDate(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="profile-minutes"
              className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
            >
              Daily Study Target (minutes)
            </label>
            <input
              id="profile-minutes"
              type="number"
              min={15}
              max={960}
              value={dailyStudyMinutes}
              onChange={(e) => setDailyStudyMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--ink)]"
            />
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--border)] pt-4">
          <button
            type="submit"
            disabled={saving || fetching}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Save Profile"}</span>
          </button>
        </div>
      </form>

      {/* Account & Data Deletion */}
      <section className="surface-card border-[#e7cba8] p-6">
        <h2 className="text-[15.5px] font-semibold text-[var(--ink)]">Delete Account &amp; Data</h2>
        <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
          Permanently deletes your user profile, bookmarks, progress, study plans, and authentication
          account. This cannot be undone.
        </p>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#d69f68] bg-[var(--warning-soft)] px-4 py-2 text-[13px] font-semibold text-[var(--warning)] hover:bg-[#f9e5cc]"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete My Account</span>
          </button>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteAccount}
              className="inline-flex items-center gap-2 rounded-lg bg-[#a1300a] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#842608] disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              <span>{deleting ? "Deleting..." : "Confirm Permanent Deletion"}</span>
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
              className="rounded-lg border border-[var(--border-strong)] px-4 py-2 text-[13px] font-medium text-[var(--ink)]"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
