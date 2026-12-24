"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";

const useEmulators = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS !== "false";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "demo-api-key",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "demo-prepai.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "demo-prepai",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "demo-prepai.appspot.com",
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let emulatorsConnected = false;

export function getFirebaseApp(): FirebaseApp {
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp());
    if (useEmulators && typeof window !== "undefined" && !emulatorsConnected) {
      // Connect via same-origin proxy (next.config.ts) so Auth Emulator works in all browser contexts.
      connectAuthEmulator(cachedAuth, window.location.origin, { disableWarnings: true });
      emulatorsConnected = true;
    }
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (!cachedDb) {
    const dbId = process.env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID?.trim();
    cachedDb = dbId
      ? getFirestore(getFirebaseApp(), dbId)
      : getFirestore(getFirebaseApp());
    if (useEmulators && typeof window !== "undefined") {
      try {
        connectFirestoreEmulator(cachedDb, "127.0.0.1", 8080);
      } catch {
        // Already connected on HMR reload
      }
    }
  }
  return cachedDb;
}

export const isUsingFirebaseEmulators = useEmulators;
