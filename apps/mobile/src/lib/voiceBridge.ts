import { NativeModules, Platform } from "react-native";

export interface NativeAudioSpec {
  inputSampleRateHz: 16000;
  outputSampleRateHz: 24000;
  channels: 1;
  encoding: "pcm_s16le";
  isExpoGo: boolean;
  nativePcmSupported: boolean;
  geminiLiveWsBase: string;
}

export function getNativeAudioSpec(): NativeAudioSpec {
  // In Expo Go, custom native PCM streaming modules are absent.
  const isExpoGo = Boolean((NativeModules as Record<string, unknown>)?.ExponentConstants) &&
    !(NativeModules as Record<string, unknown>)?.PrepAiAudioStream;

  return {
    inputSampleRateHz: 16000,
    outputSampleRateHz: 24000,
    channels: 1,
    encoding: "pcm_s16le",
    isExpoGo: Platform.OS !== "web" && isExpoGo,
    nativePcmSupported: Platform.OS !== "web" && !isExpoGo,
    geminiLiveWsBase:
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained",
  };
}

export function buildGeminiLiveWsUrl(ephemeralToken: string): string {
  const { geminiLiveWsBase } = getNativeAudioSpec();
  return `${geminiLiveWsBase}?access_token=${encodeURIComponent(ephemeralToken)}`;
}
