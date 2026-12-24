# PrepAI Mobile — Expo Integration & Native Audio Dev Build Guide

## Architecture Summary
- **Shared Contracts:** `apps/mobile` consumes `@prepai/shared-types` and `@prepai/api-client` directly via workspace links.
- **Auth:** `apps/mobile/src/lib/firebase.ts` authenticates against Firebase Auth (or local Firebase Auth Emulator via `EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`) and supplies fresh `Bearer` ID tokens to `prepAiClient`.
- **Voice Audio Spec:**
  - Microphone capture: `16 kHz` mono `pcm_s16le`
  - Tutor playback: `24 kHz` mono `pcm_s16le`
  - Ephemeral token: minted on FastAPI (`POST /api/v1/voice/sessions/{id}/token`) using `v1beta` `auth_tokens.create` (`uses=1`). Never store permanent `GEMINI_API_KEY` in `EXPO_PUBLIC_*`.

## Why Native Audio Requires an EAS Development Build
Expo Go does not bundle custom native 16 kHz / 24 kHz bidirectional PCM streaming modules.
- In **Expo Go**, `VoiceScreen` automatically falls back to caption/transcript mode while preserving explicit consent and session privacy controls.
- In an **EAS Development Build**, the native audio bridge connects directly to `BidiGenerateContentConstrained` using the short-lived ephemeral token.

## Building an Expo Development Client (Android / iOS)
```bash
# From apps/mobile
npx expo install expo-dev-client
eas build --profile development --platform android
# or for iOS simulator/device:
eas build --profile development --platform ios
```
