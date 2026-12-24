import { createPrepAiClient } from "@prepai/api-client";
import { getMobileAccessToken } from "./firebase";

declare const process: { env?: Record<string, string | undefined> };

const API_BASE_URL = process.env?.EXPO_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export const prepAiClient = createPrepAiClient({
  baseUrl: API_BASE_URL,
  getAccessToken: getMobileAccessToken,
});
