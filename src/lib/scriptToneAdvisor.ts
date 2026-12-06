import {
  findVoiceProfile,
  getVideoFormatProfile,
  type EmotionOption,
  type LanguageLock,
  type VideoDurationBucket,
  type VideoFormatType,
} from "../data/voices";
import { estimateSpeechSeconds } from "./audioEngine";
import { hasBeatTags, stripBeatTags } from "./shortsBeats";

export interface ScriptToneSuggestion {
  emotion: EmotionOption;
  recommendedVoiceId: string;
  recommendedVoiceLabel: string;
  recommendedLanguageLock: LanguageLock;
  speed: number;
  pauseMs: number;
  suggestedFormat: VideoFormatType;
  suggestedDuration: VideoDurationBucket;
  broadcastMastering: boolean;
  shortsBeatMode: boolean;
  expressionOverride: boolean;
  stylePrompt: string;
  headlineBn: string;
  storyArcBn: string;
  reasonBn: string;
  estSeconds: number;
  source: "instant" | "ai";
}

const SUSPENSE_PATTERNS: RegExp[] = [
  /রহস্য|ভয়ঙ্কর|ভয়ঙ্কর|ভয়ানক|ভয়ানক|আতঙ্ক|অন্ধকার|নিস্তব্ধ|গোপন|অজানা|অদ্ভুত/gi,
  /শিকার|মাংসখেকো|বিষাক্ত|বিষ|মৃত্যু|বিপজ্জনক|বিপন্ন|প্রতিশোধ|হঠাৎ|অচেনা|ফাঁদ|ছদ্মবেশ/gi,
  /গহীন|গা ছমছম|ভৌতিক|নিখোঁজ|সাবধান|সত্যিটা|লুকিয়ে|লুকিয়ে|ছায়া|ছায়া|রাত|কিন্তু/gi,
  /\b(mystery|secret|deadly|venom|predator|dark|shadow|vanish|suddenly|terrifying|haunting|trap|crime|eerie|midnight|poison|danger|hidden)\b/gi,
];

const DRAMATIC_PATTERNS: RegExp[] = [
  /কল্পনা করুন|প্রকৃতি|বিস্ময়|বিস্ময়|অবিশ্বাস্য|আশ্চর্য|ইতিহাস|প্রাচীন|ডাইনোসর|বিবর্তন/gi,
  /বিজ্ঞানী|গবেষণা|সমুদ্র|মহাকাশ|পৃথিবী|জঙ্গল|সুন্দরবন|বৃহত্তম|ক্ষুদ্রতম|বৈশিষ্ট্য|জীবন্ত|বিলুপ্ত|প্রজাতি|চমকপ্রদ|অবাক/gi,
  /\b(imagine|nature|wildlife|ocean|ancient|dinosaur|evolution|scientist|universe|planet|incredible|extraordinary|century|species|history|survival)\b/gi,
];

const WARM_PATTERNS: RegExp[] = [
  /ভালোবাসা|ক্ষমা|দয়া|দয়া|সহানুভূতি|অহংকার|হৃদয়|হৃদয়|কষ্ট|অশ্রু|অনুপ্রেরণা|শিক্ষা|ধৈর্য|কৃতজ্ঞ|মমতা|বন্ধু/gi,
  /\b(kindness|forgive|forgiveness|heart|family|compassion|moral|lesson|hope|gentle|gratitude|love|soul)\b/gi,
];

const ENERGETIC_PATTERNS: RegExp[] = [
  /বিশ্বাসই করবেন না|শেষ পর্যন্ত|শেষের তিন সেকেন্ড|সাবস্ক্রাইব|শেয়ার|শেয়ার|ভাইরাল|গ্যাজেট|দারুণ|অসাধারণ|টপ\s*\d+/gi,
  /\b(viral|insane|crazy|hack|gadget|top\s+\d+|subscribe|wait until|mind-?blowing|unbelievable)\b/gi,
];

const CONVERSATIONAL_PATTERNS: RegExp[] = [
  /আপনি কি জানেন|চলুন|আসুন|আমরা সবাই|সহজ|কারণ|আসলে|ধরুন|বলতে গেলে|টিপস|দৈনন্দিন/gi,
  /\b(welcome back|let's|wondered why|basically|actually|you know|everyday|simple|reason)\b/gi,
];

const WILDLIFE_NATURE_RX =
  /মাছ|প্রাণী|পাখি|গাছ|পাতা|জঙ্গল|সুন্দরবন|সমুদ্র|নদী|মহাশোল|শিকার|পিঁপড়া|পিঁপড়া|মৌমাছি|ডিম|বাঘ|সাপ|অক্টোপাস|গিরগিটি|কাক|কোকিল|সিহর্স|বাদুড়|বাদুড়|বন্য|প্রকৃতি|পোকা|মুরগি|wildlife|animal|ocean|forest|species/gi;

const TWIST_CONNECTOR_RX = /কিন্তু|অথচ|ঠিক তখনই|হঠাৎ|আশ্চর্যের|অবাক করা|আসল সত্য|রহস্যটা|তবে/gi;
const OUTRO_CTA_RX = /সাথেই থাকুন|সাবস্ক্রাইব|কমেন্টে|লাইক|ফলো|শেয়ার|শেয়ার|subscribe|comment|follow/i;

function countMatches(text: string, patterns: RegExp[]): number {
  let count = 0;
  for (const rx of patterns) {
    const matches = text.match(rx);
    if (matches) count += matches.length;
  }
  return count;
}

function getVoiceLabel(voiceId: string): string {
  if (voiceId === "Fenrir") return "বাংলা তথ্যচিত্র (Fenrir)";
  const profile = findVoiceProfile(voiceId);
  return profile ? profile.name : voiceId;
}

function detectLanguageLock(text: string): LanguageLock {
  const bnChars = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const enWords = (text.match(/\b[a-zA-Z]{2,}\b/g) || []).length;
  if (bnChars >= 12 && enWords >= 2) return "bn_bilingual";
  if (bnChars >= 12) return "bn";
  if (enWords >= 4) return "en";
  return "auto";
}

function buildStoryStylePrompt(
  emotion: EmotionOption,
  hasWildlife: boolean,
  hasTwist: boolean,
  hasOutro: boolean
): string {
  const domain = hasWildlife ? "wildlife and nature documentary" : "documentary";
  const arcNote = hasTwist
    ? "building steady tension through the turning point"
    : "maintaining engaging narrative flow";
  const outroNote = hasOutro ? "with a confident warm closing" : "with one consistent locked tone";

  switch (emotion) {
    case "Suspenseful":
      return `Gripping Bengali ${domain} narrator with steady mysterious weight, ${arcNote}, and controlled studio pacing ${outroNote}`;
    case "Dramatic":
      return `Authoritative Bengali ${domain} narrator with vivid curiosity, crisp diction, ${arcNote}, ${outroNote}`;
    case "Warm":
      return `Warm, empathetic Bengali storyteller with heartfelt resonance, unhurried emotional depth, and gentle clarity ${outroNote}`;
    case "Energetic":
      return `Crisp, lively YouTube presenter with sharp hook energy, clean articulation, and high-retention pacing`;
    case "Conversational":
      return `Friendly, natural Bengali explainer narrator speaking clearly with relaxed everyday cadence ${outroNote}`;
    default:
      return `Calm, steady Bengali ${domain} narrator with crisp pronunciation and uniform studio tone from start to finish`;
  }
}

export function analyzeScriptTone(
  rawScript: string,
  currentFormat: VideoFormatType
): ScriptToneSuggestion | null {
  const spokenText = stripBeatTags(rawScript).trim();
  if (spokenText.length < 24) {
    return null;
  }

  // Segment the story into Opening, Middle, and Ending to inspect the full arc
  const sentences = spokenText
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const totalSents = Math.max(1, sentences.length);
  const openingText = sentences.slice(0, Math.max(1, Math.ceil(totalSents * 0.25))).join(" ");
  const endingText = sentences.slice(Math.max(0, totalSents - Math.max(1, Math.ceil(totalSents * 0.25)))).join(" ");
  const middleText =
    totalSents > 2
      ? sentences.slice(Math.ceil(totalSents * 0.25), totalSents - Math.ceil(totalSents * 0.25)).join(" ")
      : spokenText;

  // Weight climax/ending slightly higher alongside full-story matches
  const suspenseScore =
    countMatches(spokenText, SUSPENSE_PATTERNS) * 2 +
    countMatches(middleText, SUSPENSE_PATTERNS) * 0.8 +
    countMatches(endingText, SUSPENSE_PATTERNS) * 1.1 +
    (spokenText.match(/\?|…|\.\.\./g)?.length ?? 0) * 0.65;
  const dramaticScore =
    countMatches(spokenText, DRAMATIC_PATTERNS) * 1.8 +
    countMatches(openingText, DRAMATIC_PATTERNS) * 0.7;
  const warmScore =
    countMatches(spokenText, WARM_PATTERNS) * 2 +
    countMatches(endingText, WARM_PATTERNS) * 1.2;
  const energeticScore =
    countMatches(spokenText, ENERGETIC_PATTERNS) * 2 +
    (spokenText.match(/!/g)?.length ?? 0) * 0.75;
  const conversationalScore = countMatches(spokenText, CONVERSATIONAL_PATTERNS) * 1.6;

  const candidates: Array<{ emotion: EmotionOption; score: number }> = [
    { emotion: "Suspenseful", score: suspenseScore },
    { emotion: "Dramatic", score: dramaticScore },
    { emotion: "Warm", score: warmScore },
    { emotion: "Energetic", score: energeticScore },
    { emotion: "Conversational", score: conversationalScore },
  ];
  const ranked = [...candidates].sort((a, b) => b.score - a.score);

  const roughSec = estimateSpeechSeconds(spokenText, 1.0);
  const top = ranked[0];
  const second = ranked[1];

  let suggestedEmotion: EmotionOption;
  if (top.score >= 1.5) {
    suggestedEmotion = top.emotion;
  } else {
    suggestedEmotion = roughSec > 160 ? "Natural" : "Dramatic";
  }

  // Decide ideal format & duration bucket from full script length
  let suggestedFormat: VideoFormatType = currentFormat;
  let suggestedDuration: VideoDurationBucket;

  if (roughSec <= 58) {
    suggestedFormat = "shorts";
    suggestedDuration = "under_1m";
  } else if (roughSec <= 115) {
    suggestedFormat = currentFormat;
    suggestedDuration = "1_to_2m";
  } else if (roughSec <= 185) {
    suggestedFormat = currentFormat;
    suggestedDuration = "2_to_3m";
  } else {
    suggestedFormat = "long";
    suggestedDuration = "3_plus_m";
  }

  const baseProfile = getVideoFormatProfile(suggestedFormat, suggestedDuration);

  let speed = baseProfile.speed;
  let pauseMs = baseProfile.pauseMs;
  if (suggestedEmotion === "Energetic") {
    speed = Math.min(1.1, Math.max(speed, 1.05));
    pauseMs = Math.min(pauseMs, 400);
  } else if (suggestedEmotion === "Suspenseful" && suggestedFormat === "long") {
    speed = Math.min(speed, 0.95);
    pauseMs = Math.max(pauseMs, 700);
  } else if (suggestedEmotion === "Warm") {
    speed = Math.min(speed, 0.95);
    pauseMs = Math.max(pauseMs, 700);
  }

  const estSeconds = estimateSpeechSeconds(spokenText, speed);
  const hasWildlife = (spokenText.match(WILDLIFE_NATURE_RX)?.length ?? 0) >= 1;
  const hasTwist = (spokenText.match(TWIST_CONNECTOR_RX)?.length ?? 0) >= 1;
  const hasQuestionHook = /\?/.test(openingText);
  const hasOutro = OUTRO_CTA_RX.test(endingText);
  const langLock = detectLanguageLock(spokenText);

  let recommendedVoiceId = "Fenrir";
  if (langLock === "en") {
    recommendedVoiceId = suggestedEmotion === "Conversational" ? "Charon" : "Fenrir";
  } else if (suggestedEmotion === "Warm") {
    recommendedVoiceId = "ananya";
  } else if (suggestedEmotion === "Energetic" && roughSec < 75) {
    recommendedVoiceId = "rohan";
  } else if (suggestedEmotion === "Suspenseful" && !hasWildlife) {
    recommendedVoiceId = "arjun";
  } else if (suggestedEmotion === "Natural" && hasWildlife) {
    recommendedVoiceId = "ashwat";
  } else {
    recommendedVoiceId = "Fenrir";
  }

  const paraCount = spokenText.split(/\n+/).filter((p) => p.trim()).length;
  const genreLabel = hasWildlife
    ? suggestedEmotion === "Suspenseful"
      ? "প্রকৃতি ও প্রাণিজগতের রহস্য"
      : "প্রকৃতি ও ওয়াইল্ডলাইফ তথ্যচিত্র"
    : suggestedEmotion === "Warm"
      ? "আবেগঘন ও মানবিক গল্প"
      : suggestedEmotion === "Suspenseful"
        ? "রহস্য ও থ্রিলার কাহিনি"
        : suggestedEmotion === "Energetic"
          ? "ভাইরাল ফ্যাক্টস ও হুক"
          : "তথ্যচিত্র ও বিজ্ঞান-কথা";

  const arcParts: string[] = [];
  arcParts.push(hasQuestionHook ? "কৌতূহলী প্রশ্ন দিয়ে শুরু" : "গল্পের মতো বর্ণনায় শুরু");
  if (hasTwist) arcParts.push("মাঝে চমক/টার্নিং পয়েন্ট");
  if (hasOutro) arcParts.push("শেষে ইউটিউব আউটট্রো");
  else if (/\?/.test(endingText)) arcParts.push("শেষে রহস্যময় প্রশ্ন");
  else arcParts.push("স্থির সমাপ্তি");

  const storyArcBn = `${genreLabel} · ${paraCount}টি অংশ (${arcParts.join(" → ")})`;

  const blendHint =
    second && second.score >= 2 && top.score - second.score <= 1.6
      ? ` (পাশাপাশি হালকা ${second.emotion} আমেজও আছে)`
      : "";

  const reasonParts: string[] = [];
  if (suggestedEmotion === "Suspenseful") {
    reasonParts.push(
      `পুরো গল্পে রহস্য ও কৌতূহলের টান স্পষ্ট${blendHint}—তাই ${suggestedEmotion} টোনে দর্শক শেষ পর্যন্ত ধরে থাকবে।`
    );
  } else if (suggestedEmotion === "Dramatic") {
    reasonParts.push(
      `তথ্যচিত্রের মতো চমক ও গাম্ভীর্য থাকায় ${suggestedEmotion} টোন${blendHint} সবচেয়ে প্রফেশনাল শোনাবে।`
    );
  } else if (suggestedEmotion === "Warm") {
    reasonParts.push(
      `গল্পে আবেগ ও মানবিক ছোঁয়া বেশি থাকায় ${suggestedEmotion} টোন ও ০.৯৫x গতি হৃদয়গ্রাহী শোনাবে।`
    );
  } else if (suggestedEmotion === "Energetic") {
    reasonParts.push(
      `দ্রুত হুক ও চটপটে উপস্থাপনা থাকায় ${suggestedEmotion} টোন শর্টসের রিটেনশন বাড়াবে।`
    );
  } else if (suggestedEmotion === "Conversational") {
    reasonParts.push(
      `সরাসরি দর্শকের সাথে কথা বলার ভঙ্গি থাকায় ${suggestedEmotion} টোন সবচেয়ে স্বাভাবিক লাগবে।`
    );
  } else {
    reasonParts.push(
      `পুরো স্ক্রিপ্ট জুড়ে ভারসাম্যপূর্ণ তথ্য থাকায় ${suggestedEmotion} টোন একদম এক-টোন ও আরামদায়ক থাকবে।`
    );
  }

  if (langLock === "bn_bilingual") {
    reasonParts.push("স্ক্রিপ্টে ইংরেজি শব্দ থাকায় Bilingual লক ভালো কাজ করবে।");
  }

  return {
    emotion: suggestedEmotion,
    recommendedVoiceId,
    recommendedVoiceLabel: getVoiceLabel(recommendedVoiceId),
    recommendedLanguageLock: langLock,
    speed,
    pauseMs,
    suggestedFormat,
    suggestedDuration,
    broadcastMastering: baseProfile.broadcastMastering,
    shortsBeatMode: hasBeatTags(rawScript),
    expressionOverride: suggestedEmotion !== "Natural",
    stylePrompt: buildStoryStylePrompt(suggestedEmotion, hasWildlife, hasTwist, hasOutro),
    headlineBn: `${suggestedEmotion} টোন · ${speed.toFixed(2)}x · ${(pauseMs / 1000).toFixed(2)}s পজ`,
    storyArcBn,
    reasonBn: reasonParts.join(" "),
    estSeconds,
    source: "instant",
  };
}

export async function analyzeScriptToneWithAI(
  rawScript: string,
  currentFormat: VideoFormatType
): Promise<ScriptToneSuggestion> {
  const cleanText = stripBeatTags(rawScript).trim();
  const response = await fetch("/api/analyze-script-tone", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      script: cleanText,
      currentFormat,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `AI story analysis failed (HTTP ${response.status}).`);
  }

  const format: VideoFormatType = data.videoFormat === "shorts" ? "shorts" : "long";
  const duration: VideoDurationBucket = data.videoDuration || (format === "shorts" ? "1_to_2m" : "2_to_3m");
  const baseProfile = getVideoFormatProfile(format, duration);
  const speed = Number(data.speed) || baseProfile.speed;
  const pauseMs = Number(data.pauseMs) || baseProfile.pauseMs;
  const emotion = (data.emotion || "Dramatic") as EmotionOption;
  const recommendedVoiceId = String(data.recommendedVoiceId || "Fenrir");
  const recommendedLanguageLock = (data.languageLock || "bn") as LanguageLock;

  return {
    emotion,
    recommendedVoiceId,
    recommendedVoiceLabel: getVoiceLabel(recommendedVoiceId),
    recommendedLanguageLock,
    speed,
    pauseMs,
    suggestedFormat: format,
    suggestedDuration: duration,
    broadcastMastering: baseProfile.broadcastMastering,
    shortsBeatMode: hasBeatTags(rawScript),
    expressionOverride: emotion !== "Natural",
    stylePrompt: String(data.stylePrompt || baseProfile.stylePrompt),
    headlineBn: `${emotion} টোন · ${speed.toFixed(2)}x · ${(pauseMs / 1000).toFixed(2)}s পজ`,
    storyArcBn: String(data.storyArcBn || "AI দ্বারা পুরো গল্প বিশ্লেষিত"),
    reasonBn: String(data.reasonBn || "পুরো গল্পের শুরু, মোড় ও সমাপ্তি বিশ্লেষণ করে এই সেটিংস সাজানো হয়েছে।"),
    estSeconds: estimateSpeechSeconds(cleanText, speed),
    source: "ai",
  };
}
