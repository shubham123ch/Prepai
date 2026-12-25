"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Award,
  BarChart3,
  Bookmark,
  BookOpen,
  Briefcase,
  CalendarDays,
  CheckSquare,
  FileSearch,
  FileText,
  GraduationCap,
  HelpCircle,
  History,
  LayoutDashboard,
  Layers,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Settings,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import { NAV_GROUPS, NAV_ITEMS, type NavItem } from "@/lib/navigation";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

function NavIcon({ name, className }: { name: NavItem["iconName"]; className?: string }) {
  const props = { className: className ?? "h-4 w-4 shrink-0", strokeWidth: 1.8 };
  switch (name) {
    case "layout-dashboard":
      return <LayoutDashboard {...props} />;
    case "award":
      return <Award {...props} />;
    case "book-open":
      return <BookOpen {...props} />;
    case "file-text":
      return <FileText {...props} />;
    case "sparkles":
      return <Sparkles {...props} />;
    case "help-circle":
      return <HelpCircle {...props} />;
    case "file-search":
      return <FileSearch {...props} />;
    case "bookmark":
      return <Bookmark {...props} />;
    case "graduation-cap":
      return <GraduationCap {...props} />;
    case "briefcase":
      return <Briefcase {...props} />;
    case "message-square":
      return <MessageSquare {...props} />;
    case "mic":
      return <Mic {...props} />;
    case "check-square":
      return <CheckSquare {...props} />;
    case "timer":
      return <Timer {...props} />;
    case "layers":
      return <Layers {...props} />;
    case "calendar":
      return <CalendarDays {...props} />;
    case "bar-chart":
      return <BarChart3 {...props} />;
    case "history":
      return <History {...props} />;
    case "settings":
      return <Settings {...props} />;
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, signOutUser } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    prepAiClient
      .getHealth()
      .then((res) => {
        if (active) setApiOnline(res.status === "ok");
      })
      .catch(() => {
        if (active) setApiOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentItem =
    NAV_ITEMS.find((item) => item.href === pathname) ??
    (pathname === "/auth"
      ? {
          href: "/auth",
          label: "Sign In",
          group: "Account" as const,
          iconName: "settings" as const,
          phase: 2,
          description: "Authenticate to save your syllabus, quizzes, and study profile.",
        }
      : NAV_ITEMS[0]);

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-[var(--border)] px-5">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-white">
            <GraduationCap className="h-4.5 w-4.5" strokeWidth={2} />
          </div>
          <div className="leading-tight">
            <span className="block text-[15px] font-semibold tracking-tight text-[var(--ink)]">
              PrepAI
            </span>
            <span className="block text-[11px] font-medium text-[var(--ink-muted)]">
              Exam Workspace
            </span>
          </div>
        </Link>
        <button
          type="button"
          className="rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3" aria-label="Primary Navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group}>
            <div className="mb-1 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
              {group}
            </div>
            <ul className="space-y-0.5">
              {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                const isActive = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium ${
                        isActive
                          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <NavIcon name={item.iconName} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.phase > 9 && (
                        <span className="ml-2 shrink-0 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                          P{item.phase}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-2 border-t border-[var(--border)] p-3">
        {user ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--canvas)] px-3 py-2">
            <Link href="/settings" className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-semibold text-[var(--ink)]">
                {user.displayName || user.email?.split("@")[0] || "Student"}
              </div>
              <div className="truncate text-[11px] text-[var(--ink-muted)]">{user.email}</div>
            </Link>
            <button
              type="button"
              onClick={() => signOutUser()}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <Link
            href="/auth"
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[12.5px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign In / Register</span>
          </Link>
        )}

        <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--canvas)] px-3 py-1.5 text-xs">
          <span className="font-medium text-[var(--ink-secondary)]">API Service</span>
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              apiOnline === true
                ? "text-[var(--success)]"
                : apiOnline === false
                  ? "text-[var(--warning)]"
                  : "text-[var(--ink-muted)]"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                apiOnline === true
                  ? "bg-[var(--success)]"
                  : apiOnline === false
                    ? "bg-[var(--warning)]"
                    : "bg-[var(--ink-muted)]"
              }`}
            />
            {apiOnline === true ? "Online" : apiOnline === false ? "Offline" : "Checking"}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--canvas)]">
      <aside className="hidden w-64 shrink-0 border-r border-[var(--border)] bg-[var(--surface)] lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/25 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 bg-[var(--surface)] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="rounded-lg p-2 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-[var(--ink)]">
                {currentItem.label}
              </div>
              <div className="hidden truncate text-[12px] text-[var(--ink-muted)] sm:block">
                {currentItem.description}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink-secondary)] sm:inline-flex">
              Phase 10 · Production Ready
            </span>
            <Link
              href="/voice"
              id="header-voice-cta"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>Voice Tutor</span>
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 sm:px-6 lg:px-8 lg:py-9">
          {children}
        </main>

        <nav
          aria-label="Mobile Quick Navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border)] bg-[var(--surface)]/95 px-2 py-2 backdrop-blur-sm lg:hidden"
        >
          {[
            { href: "/", label: "Home", icon: "layout-dashboard" as const },
            { href: "/syllabus", label: "Syllabus", icon: "book-open" as const },
            { href: "/tutor", label: "Tutor", icon: "message-square" as const },
            { href: "/quizzes", label: "Quizzes", icon: "check-square" as const },
            { href: "/voice", label: "Voice", icon: "mic" as const },
          ].map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex min-w-[56px] flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium ${
                  active ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                }`}
              >
                <NavIcon name={tab.icon} className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
