import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type {
  ConversationSaveMode,
  LanguageMode,
  VoiceSessionSummary,
} from "@prepai/shared-types";
import { prepAiClient } from "../lib/api";
import type { MobileAuthSession } from "../lib/firebase";
import { getNativeAudioSpec } from "../lib/voiceBridge";
import { COLORS, sharedStyles } from "../theme";

export function VoiceScreen({ session }: { session: MobileAuthSession | null }) {
  const [language, setLanguage] = useState<LanguageMode>("hinglish");
  const [saveMode, setSaveMode] = useState<ConversationSaveMode>("none");
  const [consentChecked, setConsentChecked] = useState(false);
  const [activeSession, setActiveSession] = useState<VoiceSessionSummary | null>(null);
  const [tokenReady, setTokenReady] = useState(false);
  const [captionInput, setCaptionInput] = useState("");
  const [captions, setCaptions] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioSpec = getNativeAudioSpec();

  const startSession = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const created = await prepAiClient.createVoiceSession({
        language,
        saveMode,
        recordingConsentAccepted: saveMode === "audio_transcript" ? consentChecked : false,
      });
      setActiveSession(created);
      setCaptions([]);
      try {
        await prepAiClient.mintVoiceToken(created.sessionId);
        setTokenReady(true);
      } catch {
        // Ephemeral token minting requires a valid live Gemini API key on backend.
        setTokenReady(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start voice session");
    } finally {
      setBusy(false);
    }
  };

  const sendCaptionTurn = async () => {
    if (!activeSession || !captionInput.trim()) return;
    const text = captionInput.trim();
    setCaptionInput("");
    setCaptions((prev) => [...prev, { role: "user", text }]);
    try {
      await prepAiClient.appendVoiceTranscript(activeSession.sessionId, "user", text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sync transcript turn");
    }
  };

  const endSession = async () => {
    if (!activeSession) return;
    setBusy(true);
    try {
      await prepAiClient.completeVoiceSession(activeSession.sessionId, 60);
      setActiveSession(null);
      setTokenReady(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete session");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>Native Audio Runtime</Text>
        <Text style={sharedStyles.body}>
          Capture: {audioSpec.inputSampleRateHz} Hz · Playback: {audioSpec.outputSampleRateHz} Hz (
          {audioSpec.encoding})
        </Text>
        <Text style={sharedStyles.muted}>
          {audioSpec.nativePcmSupported
            ? "Development build detected — native PCM audio bridge ready."
            : "Expo Go / Web preview — live 16/24 kHz PCM streaming requires an EAS Development Build. Text-caption fallback remains active."}
        </Text>
      </View>

      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>Conversation Storage Mode</Text>
        <View style={sharedStyles.row}>
          {(["none", "transcript", "audio_transcript"] as const).map((mode) => (
            <Pressable
              key={mode}
              onPress={() => {
                setSaveMode(mode);
                if (mode !== "audio_transcript") setConsentChecked(false);
              }}
              style={[sharedStyles.chip, saveMode === mode && sharedStyles.chipActive]}
            >
              <Text style={[sharedStyles.chipText, saveMode === mode && sharedStyles.chipTextActive]}>
                {mode === "none" ? "Do Not Save" : mode === "transcript" ? "Transcript" : "Audio+Text"}
              </Text>
            </Pressable>
          ))}
        </View>

        {saveMode === "audio_transcript" && (
          <Pressable
            style={[sharedStyles.subtleCard, { borderColor: consentChecked ? COLORS.accent : COLORS.border }]}
            onPress={() => setConsentChecked((v) => !v)}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: COLORS.ink }}>
              {consentChecked ? "[✓] Explicit Recording Consent Granted" : "[ ] Grant Explicit Recording Consent"}
            </Text>
            <Text style={sharedStyles.muted}>
              Microphone permission alone does not authorize audio storage.
            </Text>
          </Pressable>
        )}

        <Text style={[sharedStyles.cardTitle, { marginTop: 6 }]}>Language</Text>
        <View style={sharedStyles.row}>
          {(["en", "hi", "hinglish"] as const).map((code) => (
            <Pressable
              key={code}
              onPress={() => setLanguage(code)}
              style={[sharedStyles.chip, language === code && sharedStyles.chipActive]}
            >
              <Text style={[sharedStyles.chipText, language === code && sharedStyles.chipTextActive]}>
                {code === "hi" ? "हिन्दी" : code === "en" ? "English" : "Hinglish"}
              </Text>
            </Pressable>
          ))}
        </View>

        {error && <Text style={sharedStyles.errorText}>{error}</Text>}

        {!session ? (
          <Text style={sharedStyles.muted}>Sign in on the Profile tab to start a voice session.</Text>
        ) : !activeSession ? (
          <Pressable
            disabled={busy || (saveMode === "audio_transcript" && !consentChecked)}
            style={[
              sharedStyles.button,
              (busy || (saveMode === "audio_transcript" && !consentChecked)) &&
                sharedStyles.buttonDisabled,
            ]}
            onPress={() => void startSession()}
          >
            <Text style={sharedStyles.buttonText}>
              {busy ? "Starting..." : "Start Voice Session"}
            </Text>
          </Pressable>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={sharedStyles.muted}>
              Session {activeSession.sessionId} ·{" "}
              {tokenReady ? "Ephemeral token minted" : "Caption fallback mode (live key pending)"}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                style={[sharedStyles.input, { flex: 1 }]}
                placeholder="Type caption or spoken turn..."
                value={captionInput}
                onChangeText={setCaptionInput}
              />
              <Pressable style={sharedStyles.button} onPress={() => void sendCaptionTurn()}>
                <Text style={sharedStyles.buttonText}>Send</Text>
              </Pressable>
            </View>
            {captions.map((c, idx) => (
              <Text key={idx} style={sharedStyles.body}>
                {c.role === "user" ? "You: " : "Tutor: "}
                {c.text}
              </Text>
            ))}
            <Pressable style={sharedStyles.secondaryButton} onPress={() => void endSession()}>
              <Text style={sharedStyles.secondaryButtonText}>End Session</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}
