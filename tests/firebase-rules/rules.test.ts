import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

const PROJECT_ID = "demo-prepai";

let testEnv: RulesTestEnvironment;

function validUserProfile(uid: string, overrides: Record<string, unknown> = {}) {
  const now = Timestamp.now();
  return {
    id: uid,
    createdBy: uid,
    createdAt: now,
    updatedAt: now,
    email: `${uid}@example.com`,
    displayName: "Aarav Sharma",
    preferredLanguage: "hinglish",
    dailyStudyMinutes: 120,
    targetExamId: null,
    targetExamDate: null,
    status: "active",
    version: 1,
    ...overrides,
  };
}

beforeAll(async () => {
  const root = path.resolve(__dirname, "../..");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(path.join(root, "firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
    storage: {
      rules: fs.readFileSync(path.join(root, "storage.rules"), "utf8"),
      host: "127.0.0.1",
      port: 9199,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe("PrepAI Firestore Security Rules", () => {
  it("denies unauthenticated access to private user profiles and admin collections", async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, "users", "alice")));
    await assertFails(setDoc(doc(anonDb, "users", "alice"), validUserProfile("alice")));
    await assertFails(getDoc(doc(anonDb, "adminUsers", "admin1")));
    await assertFails(getDoc(doc(anonDb, "systemConfiguration", "global")));
  });

  it("allows owners to create, read, and update their own profile without changing ownership fields", async () => {
    const aliceDb = testEnv.authenticatedContext("alice").firestore();
    const profileRef = doc(aliceDb, "users", "alice");

    await assertSucceeds(setDoc(profileRef, validUserProfile("alice")));
    await assertSucceeds(getDoc(profileRef));
    await assertSucceeds(
      updateDoc(profileRef, {
        displayName: "Aarav S.",
        preferredLanguage: "hi",
        version: 2,
      })
    );

    // Ownership mutation must fail
    await assertFails(updateDoc(profileRef, { createdBy: "mallory" }));
    await assertFails(updateDoc(profileRef, { id: "mallory" }));
    // Direct client deletion must fail (orchestrated via backend Admin SDK)
    await assertFails(deleteDoc(profileRef));
  });

  it("blocks cross-user reads and writes completely", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", "alice"), validUserProfile("alice"));
      await setDoc(doc(ctx.firestore(), "users", "alice", "bookmarks", "b1"), { title: "Polity" });
    });

    const bobDb = testEnv.authenticatedContext("bob").firestore();
    await assertFails(getDoc(doc(bobDb, "users", "alice")));
    await assertFails(updateDoc(doc(bobDb, "users", "alice"), { displayName: "Hacked" }));
    await assertFails(getDoc(doc(bobDb, "users", "alice", "bookmarks", "b1")));
    await assertFails(setDoc(doc(bobDb, "users", "alice", "bookmarks", "b2"), { title: "Evil" }));
  });

  it("rejects invalid language or study minutes values", async () => {
    const aliceDb = testEnv.authenticatedContext("alice").firestore();
    await assertFails(
      setDoc(doc(aliceDb, "users", "alice"), validUserProfile("alice", { preferredLanguage: "xx" }))
    );
    await assertFails(
      setDoc(doc(aliceDb, "users", "alice"), validUserProfile("alice", { dailyStudyMinutes: 5 }))
    );
  });

  it("exposes only published exams for reading and blocks all client writes", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "exams", "ssc-cgl"), { status: "published", name: "SSC CGL" });
      await setDoc(doc(ctx.firestore(), "exams", "draft-exam"), { status: "draft", name: "Draft" });
    });

    const anonDb = testEnv.unauthenticatedContext().firestore();
    const aliceDb = testEnv.authenticatedContext("alice").firestore();
    await assertSucceeds(getDoc(doc(anonDb, "exams", "ssc-cgl")));
    await assertFails(getDoc(doc(anonDb, "exams", "draft-exam")));
    await assertFails(setDoc(doc(aliceDb, "exams", "ssc-cgl"), { status: "published", name: "Tampered" }));
  });

  it("locks backend-owned quizAttempts, voiceSessions, and admin collections against client writes", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "voiceSessions", "vs1"), { userId: "alice", saveMode: "none" });
      await setDoc(doc(ctx.firestore(), "users", "alice", "quizAttempts", "qa1"), { score: 85 });
    });

    const aliceDb = testEnv.authenticatedContext("alice").firestore();
    const bobDb = testEnv.authenticatedContext("bob").firestore();

    await assertSucceeds(getDoc(doc(aliceDb, "voiceSessions", "vs1")));
    await assertFails(getDoc(doc(bobDb, "voiceSessions", "vs1")));
    await assertFails(setDoc(doc(aliceDb, "voiceSessions", "vs2"), { userId: "alice" }));

    await assertSucceeds(getDoc(doc(aliceDb, "users", "alice", "quizAttempts", "qa1")));
    await assertFails(setDoc(doc(aliceDb, "users", "alice", "quizAttempts", "qa2"), { score: 100 }));
    await assertFails(setDoc(doc(aliceDb, "adminUsers", "alice"), { role: "admin" }));
  });
});

describe("PrepAI Cloud Storage Security Rules", () => {
  it("allows owner PDF uploads to syllabus-uploads and blocks cross-user or invalid MIME types", async () => {
    const aliceStorage = testEnv.authenticatedContext("alice").storage();
    const bobStorage = testEnv.authenticatedContext("bob").storage();

    const alicePdfRef = ref(aliceStorage, "users/alice/syllabus-uploads/doc1/syllabus.pdf");
    await assertSucceeds(
      uploadBytes(alicePdfRef, new Uint8Array([37, 80, 68, 70]), {
        contentType: "application/pdf",
      })
    );
    await assertSucceeds(getBytes(alicePdfRef));

    const bobReadAliceRef = ref(bobStorage, "users/alice/syllabus-uploads/doc1/syllabus.pdf");
    await assertFails(getBytes(bobReadAliceRef));

    const badMimeRef = ref(aliceStorage, "users/alice/syllabus-uploads/doc2/malware.exe");
    await assertFails(
      uploadBytes(badMimeRef, new Uint8Array([1, 2, 3]), {
        contentType: "application/octet-stream",
      })
    );

    // Direct client writes to private voice recordings are forbidden (backend consent flow only)
    const recRef = ref(aliceStorage, "users/alice/voice-recordings/vs1/audio.pcm");
    await assertFails(
      uploadBytes(recRef, new Uint8Array([1, 2, 3]), { contentType: "audio/pcm" })
    );
  });
});
