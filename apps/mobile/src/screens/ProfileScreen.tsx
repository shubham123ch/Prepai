import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { LanguageMode } from "@prepai/shared-types";
import { prepAiClient } from "../lib/api";
import {
  clearMobileSession,
  registerMobileWithEmail,
  signInMobileWithEmail,
  type MobileAuthSession,
} from "../lib/firebase";
import { sharedStyles } from "../theme";

interface Props {
  session: MobileAuthSession | null;
  onSessionChange: (next: MobileAuthSession | null) => void;
}

export function ProfileScreen({ session, onSessionChange }: Props) {
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [language, setLanguage] = useState<LanguageMode>("en");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleAuth = async () => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const next =
        mode === "signin"
          ? await signInMobileWithEmail(email.trim(), password)
          : await registerMobileWithEmail(email.trim(), password, displayName);
      onSessionChange(next);
      setStatusMsg("Signed in successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLang = async (nextLang: LanguageMode) => {
    setLanguage(nextLang);
    if (!session) return;
    try {
      await prepAiClient.updateMe({ preferredLanguage: nextLang });
      setStatusMsg("Language preference synced.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile");
    }
  };

  const handleDeleteAccount = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await prepAiClient.deleteMe();
      clearMobileSession();
      onSessionChange(null);
      setStatusMsg("Account and all stored data deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <View style={sharedStyles.card}>
        <View style={sharedStyles.row}>
          <Pressable
            onPress={() => setMode("signin")}
            style={[sharedStyles.chip, mode === "signin" && sharedStyles.chipActive]}
          >
            <Text style={[sharedStyles.chipText, mode === "signin" && sharedStyles.chipTextActive]}>
              Sign In
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setMode("register")}
            style={[sharedStyles.chip, mode === "register" && sharedStyles.chipActive]}
          >
            <Text style={[sharedStyles.chipText, mode === "register" && sharedStyles.chipTextActive]}>
              Register
            </Text>
          </Pressable>
        </View>
        {mode === "register" && (
          <TextInput
            style={sharedStyles.input}
            placeholder="Full Name"
            value={displayName}
            onChangeText={setDisplayName}
          />
        )}
        <TextInput
          style={sharedStyles.input}
          placeholder="Email"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={sharedStyles.input}
          placeholder="Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        {error && <Text style={sharedStyles.errorText}>{error}</Text>}
        {statusMsg && <Text style={sharedStyles.muted}>{statusMsg}</Text>}
        <Pressable
          disabled={busy}
          style={[sharedStyles.button, busy && sharedStyles.buttonDisabled]}
          onPress={() => void handleAuth()}
        >
          <Text style={sharedStyles.buttonText}>
            {busy ? "Working..." : mode === "signin" ? "Sign In" : "Create Account"}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>{session.displayName}</Text>
        <Text style={sharedStyles.muted}>{session.email}</Text>
        <Text style={[sharedStyles.cardTitle, { marginTop: 8 }]}>Preferred Language</Text>
        <View style={sharedStyles.row}>
          {(["en", "hi", "hinglish"] as const).map((code) => (
            <Pressable
              key={code}
              onPress={() => void handleSaveLang(code)}
              style={[sharedStyles.chip, language === code && sharedStyles.chipActive]}
            >
              <Text style={[sharedStyles.chipText, language === code && sharedStyles.chipTextActive]}>
                {code === "hi" ? "हिन्दी" : code === "en" ? "English" : "Hinglish"}
              </Text>
            </Pressable>
          ))}
        </View>
        {error && <Text style={sharedStyles.errorText}>{error}</Text>}
        {statusMsg && <Text style={sharedStyles.muted}>{statusMsg}</Text>}
        <Pressable
          style={sharedStyles.secondaryButton}
          onPress={() => {
            clearMobileSession();
            onSessionChange(null);
          }}
        >
          <Text style={sharedStyles.secondaryButtonText}>Sign Out</Text>
        </Pressable>
        <Pressable
          disabled={busy}
          style={sharedStyles.secondaryButton}
          onPress={() => void handleDeleteAccount()}
        >
          <Text style={[sharedStyles.secondaryButtonText, { color: "#A1520A" }]}>
            Delete Account &amp; Data
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
