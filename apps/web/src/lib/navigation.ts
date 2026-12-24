export interface NavItem {
  href: string;
  label: string;
  group: "Study" | "AI Tutoring" | "Practice" | "Account";
  iconName:
    | "layout-dashboard"
    | "award"
    | "book-open"
    | "file-text"
    | "message-square"
    | "mic"
    | "check-square"
    | "timer"
    | "layers"
    | "calendar"
    | "bar-chart"
    | "history"
    | "settings";
  phase: number;
  description: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Dashboard",
    group: "Study",
    iconName: "layout-dashboard",
    phase: 1,
    description: "Overview of your exams, syllabus completion, and revision schedule.",
  },
  {
    href: "/exams",
    label: "My Examinations",
    group: "Study",
    iconName: "award",
    phase: 3,
    description: "Manage target exams (SSC, Banking, Railways, State, Technical, and custom).",
  },
  {
    href: "/syllabus",
    label: "My Syllabus",
    group: "Study",
    iconName: "book-open",
    phase: 3,
    description: "Upload PDF, DOCX, PPTX, TXT, or scanned images to extract structured topics.",
  },
  {
    href: "/materials",
    label: "Study Materials",
    group: "Study",
    iconName: "file-text",
    phase: 4,
    description: "Syllabus-grounded notes, formulas, comparisons, and revision summaries.",
  },
  {
    href: "/tutor",
    label: "AI Tutor",
    group: "AI Tutoring",
    iconName: "message-square",
    phase: 6,
    description: "Text-based tutor grounded in your uploaded syllabus with citations.",
  },
  {
    href: "/voice",
    label: "Voice Tutor",
    group: "AI Tutoring",
    iconName: "mic",
    phase: 7,
    description: "Real-time bilingual voice tutoring with user-controlled storage privacy.",
  },
  {
    href: "/quizzes",
    label: "Practice Quizzes",
    group: "Practice",
    iconName: "check-square",
    phase: 5,
    description: "Topic-wise and chapter-wise drills with instant explanations.",
  },
  {
    href: "/mocks",
    label: "Mock Tests",
    group: "Practice",
    iconName: "timer",
    phase: 5,
    description: "Full-length timed mock examinations with negative marking and analytics.",
  },
  {
    href: "/flashcards",
    label: "Flashcards",
    group: "Practice",
    iconName: "layers",
    phase: 4,
    description: "Active recall decks generated from your syllabus topics.",
  },
  {
    href: "/planner",
    label: "Study Planner",
    group: "Account",
    iconName: "calendar",
    phase: 9,
    description: "Personalized daily and weekly study plans with spaced repetition.",
  },
  {
    href: "/analytics",
    label: "Progress Analytics",
    group: "Account",
    iconName: "bar-chart",
    phase: 9,
    description: "Accuracy trends, time-per-topic breakdowns, and weak-area detection.",
  },
  {
    href: "/history",
    label: "Conversation History",
    group: "Account",
    iconName: "history",
    phase: 7,
    description: "Search, review, and delete saved transcripts and consented recordings.",
  },
  {
    href: "/settings",
    label: "Profile & Settings",
    group: "Account",
    iconName: "settings",
    phase: 2,
    description: "Account security, preferred language, privacy defaults, and data deletion.",
  },
];

export const NAV_GROUPS: Array<NavItem["group"]> = [
  "Study",
  "AI Tutoring",
  "Practice",
  "Account",
];
