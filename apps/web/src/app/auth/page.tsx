"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Lock, Mail, User as UserIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type AuthMode = "signin" | "signup" | "reset";

export default function AuthPage() {
  const router = useRouter();
  const { user, signInWithEmail, signUpWithEmail, signInWithGoogle, sendResetEmail } = useAuth();

  const [mode, setMode] = useState<AuthMode>("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      if (mode === "signup") {
        await signUpWithEmail(displayName, email, password);
        router.push("/settings");
      } else if (mode === "signin") {
        await signInWithEmail(email, password);
        router.push("/");
      } else {
        await sendResetEmail(email);
        setNotice("Password reset link sent (check the local Auth Emulator logs).");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (user) {
    return (
      <div className="mx-auto max-w-md">
        <div className="surface-card space-y-4 p-7 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <h1 className="font-display text-3xl text-[var(--ink)]">You&apos;re signed in</h1>
          <p className="text-[14px] text-[var(--ink-secondary)]">
            Active account: <strong>{user.email}</strong>
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => router.push("/")}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              Go to Dashboard
            </button>
            <button
              type="button"
              onClick={() => router.push("/settings")}
              className="rounded-lg border border-[var(--border-strong)] px-4 py-2 text-[13.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              Profile &amp; Settings
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="surface-card p-7">
        <div className="mb-6">
          <h1 className="font-display text-3xl text-[var(--ink)]">
            {mode === "signin"
              ? "Welcome back"
              : mode === "signup"
                ? "Create your PrepAI account"
                : "Reset password"}
          </h1>
          <p className="mt-1 text-[13.5px] text-[var(--ink-secondary)]">
            {mode === "signin"
              ? "Sign in to access your saved study profile, exams, and preferences."
              : mode === "signup"
                ? "Register with email and password or Google. Accounts stay private."
                : "Enter your email to receive a password reset link."}
          </p>
        </div>

        <div className="mb-5 grid grid-cols-3 rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-1 text-[12.5px] font-medium">
          {(
            [
              ["signin", "Sign In"],
              ["signup", "Register"],
              ["reset", "Reset"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-1.5 ${
                mode === key
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-lg border border-[#e7cba8] bg-[var(--warning-soft)] px-3 py-2.5 text-[12.5px] text-[var(--warning)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-[#b9dfc9] bg-[var(--success-soft)] px-3 py-2.5 text-[12.5px] text-[var(--success)]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
              >
                Full Name
              </label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] py-2 pl-9 pr-3 text-[14px] text-[var(--ink)]"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.com"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] py-2 pl-9 pr-3 text-[14px] text-[var(--ink)]"
              />
            </div>
          </div>

          {mode !== "reset" && (
            <div>
              <label
                htmlFor="auth-password"
                className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] py-2 pl-9 pr-3 text-[14px] text-[var(--ink)]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[14px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {submitting
              ? "Working..."
              : mode === "signin"
                ? "Sign In"
                : mode === "signup"
                  ? "Create Account"
                  : "Send Reset Link"}
          </button>
        </form>

        {mode !== "reset" && (
          <div className="mt-5">
            <div className="relative flex items-center py-2">
              <div className="flex-grow border-t border-[var(--border)]" />
              <span className="mx-3 text-[11px] font-medium uppercase text-[var(--ink-muted)]">
                or
              </span>
              <div className="flex-grow border-t border-[var(--border)]" />
            </div>
            <button
              type="button"
              onClick={handleGoogle}
              disabled={submitting}
              className="mt-2 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
            >
              Continue with Google
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
