import { createPrepAiClient } from "@prepai/api-client";
import { getFirebaseAuth } from "./firebase";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "/backend";

export const prepAiClient = createPrepAiClient({
  baseUrl: API_BASE_URL,
  getAccessToken: async () => {
    if (typeof window === "undefined") return null;
    try {
      const auth = getFirebaseAuth();
      return auth.currentUser ? await auth.currentUser.getIdToken() : null;
    } catch {
      return null;
    }
  },
});
