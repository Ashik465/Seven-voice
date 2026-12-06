import type {
  EmotionOption,
  LanguageLock,
  TtsModelId,
  VoiceId,
  VoiceProfile,
} from "../data/voices";

export interface SavedCustomVoice extends VoiceProfile {
  isCustom: true;
  defaultEmotion: EmotionOption;
  defaultPauseMs: number;
  createdAt: number;
}

const STORAGE_KEY = "voxgemini_custom_voices_v1";

const FEMALE_BASE_VOICES = new Set<VoiceId>(["Aoede", "Kore", "Zephyr", "Leda"]);
const CUSTOM_ACCENT_PALETTE = [
  "#c084fc",
  "#34d399",
  "#f472b6",
  "#38bdf8",
  "#fbbf24",
  "#fb7185",
];

export function inferGenderFromBaseVoice(baseVoice: VoiceId): "Male" | "Female" {
  return FEMALE_BASE_VOICES.has(baseVoice) ? "Female" : "Male";
}

export function loadCustomVoices(): SavedCustomVoice[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedCustomVoice =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.baseVoiceId === "string"
    );
  } catch {
    return [];
  }
}

export function persistCustomVoices(voices: SavedCustomVoice[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(voices));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function createCustomVoiceRecord(params: {
  name: string;
  baseVoiceId: VoiceId;
  narrativeStyle: string;
  pitchProfile: string;
  cadenceProfile: string;
  generatedStylePrompt: string;
  recommendedEmotion: EmotionOption;
  recommendedSpeed: number;
  recommendedPauseMs: number;
  sampleLine: string;
  existingCount: number;
  languageLock?: LanguageLock;
  ttsModel?: TtsModelId;
  shortsBeatMode?: boolean;
  broadcastMastering?: boolean;
  expressionOverrideEnabled?: boolean;
  languageBadge?: string;
}): SavedCustomVoice {
  const cleanName = params.name.trim();
  const accentColor =
    CUSTOM_ACCENT_PALETTE[params.existingCount % CUSTOM_ACCENT_PALETTE.length];
  const resolvedLanguageLock: LanguageLock =
    params.languageLock ?? (/[\u0980-\u09FF]/.test(params.sampleLine) ? "bn" : "auto");

  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    baseVoiceId: params.baseVoiceId,
    name: cleanName,
    subtitle: params.narrativeStyle || "Custom Style Match",
    category: "Saved Custom",
    gender: inferGenderFromBaseVoice(params.baseVoiceId),
    tone: params.pitchProfile || "Matched Studio Profile",
    register: params.recommendedEmotion,
    bestFor: params.cadenceProfile || "Custom matched YouTube narration",
    languageBadge: params.languageBadge || "Saved Custom",
    defaultLanguageLock: resolvedLanguageLock,
    lockedStylePrompt: params.generatedStylePrompt,
    defaultSpeed: params.recommendedSpeed,
    defaultEmotion: params.recommendedEmotion,
    defaultPauseMs: params.recommendedPauseMs,
    defaultTtsModel: params.ttsModel,
    defaultShortsBeatMode: params.shortsBeatMode,
    defaultBroadcastMastering: params.broadcastMastering,
    defaultExpressionOverride: params.expressionOverrideEnabled,
    accentColor,
    sampleLine:
      params.sampleLine.trim() ||
      "একটি দারুণ গল্প বলার জন্য সঠিক কণ্ঠ আর নিখুঁত বিরতিই সবচেয়ে বড় শক্তি।",
    isCustom: true,
    createdAt: Date.now(),
  };
}
