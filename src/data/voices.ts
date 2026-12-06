export type VoiceId =
  | "Fenrir"
  | "Charon"
  | "Orus"
  | "Puck"
  | "Aoede"
  | "Kore"
  | "Zephyr"
  | "Leda";

export type LanguageLock = "auto" | "bn" | "bn_bilingual" | "en";

export type TtsModelId =
  | "gemini-3.8-flash-lite-tts"
  | "gemini-2.5-flash-preview-tts"
  | "gemini-3.8-flash-tts";

export const TTS_MODEL_OPTIONS: {
  id: TtsModelId;
  label: string;
}[] = [
  {
    id: "gemini-3.8-flash-lite-tts",
    label: "Gemini 3.8 Flash Lite (Latest · Bilingual & Shorts)",
  },
  {
    id: "gemini-2.5-flash-preview-tts",
    label: "Gemini 2.5 Classic (Original বাংলা তথ্যচিত্র)",
  },
  {
    id: "gemini-3.8-flash-tts",
    label: "Gemini 3.8 Flash Flagship (Expressive Studio)",
  },
];

export interface VoiceProfile {
  id: string;
  baseVoiceId: VoiceId;
  name: string;
  subtitle: string;
  category: "Bangla YouTube" | "Gemini Core" | "Saved Custom";
  gender: "Male" | "Female";
  tone: string;
  register: string;
  bestFor: string;
  languageBadge: string;
  defaultLanguageLock: LanguageLock;
  lockedStylePrompt: string;
  defaultSpeed: number;
  defaultEmotion?: EmotionOption;
  defaultPauseMs?: number;
  defaultTtsModel?: TtsModelId;
  defaultShortsBeatMode?: boolean;
  defaultBroadcastMastering?: boolean;
  defaultExpressionOverride?: boolean;
  defaultStylePrompt?: string;
  accentColor: string;
  sampleLine: string;
  referenceAudioUrl?: string;
  referenceNote?: string;
  isCustom?: boolean;
}

export const STUDIO_VOICES: VoiceProfile[] = [
  {
    id: "subhajit",
    baseVoiceId: "Fenrir",
    name: "Subhajit",
    subtitle: "Grounded Bengali Storyteller",
    category: "Bangla YouTube",
    gender: "Male",
    tone: "Grounded & Resonant Baritone",
    register: "Low-Mid Baritone",
    bestFor: "Bangla documentaries, heritage, science & deep storytelling",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    lockedStylePrompt:
      "Grounded Bengali storyteller with a low-mid resonant baritone, poised articulation, warm intellectual weight, and steady documentary rhythm without ever rushing",
    defaultSpeed: 0.95,
    accentColor: "#e09f3e",
    sampleLine:
      "বাঙালির পাতে ইলিশ মানেই এক অন্যরকম আবেগ। কিন্তু আপনি কি জানেন, জীবনের বেশিরভাগ সময় গভীর সমুদ্রে কাটালেও ডিম পাড়ার সময় হলেই ইলিশ ছুটে আসে মিঠা পানির নদীতে?",
    referenceAudioUrl:
      "/assets/aistudio/ElevenLabs_2026-11-21T07_25_21_Subhajit_-_Grounded_Bengali_Storyteller_pvc_s50_sim75_v4_4335e6ba.mp3",
    referenceNote: "Matched acoustic profile via Gemini Fenrir · includes your uploaded reference clip",
  },
  {
    id: "ashwat",
    baseVoiceId: "Charon",
    name: "Ashwat",
    subtitle: "Calm & Pleasant Storyteller",
    category: "Bangla YouTube",
    gender: "Male",
    tone: "Calm, Pleasant & Measured",
    register: "Smooth Mid-Low",
    bestFor: "Bangla nature facts, video essays & soothing narration",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    lockedStylePrompt:
      "Calm, pleasant Bengali narrator with smooth mid-low resonance, gentle clarity, balanced intellectual pacing, and soft natural phrasing",
    defaultSpeed: 1.0,
    accentColor: "#38bdf8",
    sampleLine:
      "প্রকৃতির এক অদ্ভুত বিস্ময় হলো বাদুড়। অন্ধকারে চোখে না দেখলেও, শব্দতরঙ্গের প্রতিধ্বনি শুনে তারা নিখুঁতভাবে পথ খুঁজে নিতে পারে।",
    referenceAudioUrl:
      "/assets/aistudio/ElevenLabs_2026-11-22T21_33_23_Ashwat_-_Calm__Pleasant_Storyteller_pvc_s50_sim75_v4_2edbfffb.mp3",
    referenceNote: "Matched acoustic profile via Gemini Charon · includes your uploaded reference clip",
  },
  {
    id: "arjun",
    baseVoiceId: "Orus",
    name: "Arjun",
    subtitle: "Bangla Suspense & Mystery",
    category: "Bangla YouTube",
    gender: "Male",
    tone: "Grave, Deep & Gripping",
    register: "Bass-Baritone",
    bestFor: "Bangla true crime, midnight horror & mystery stories",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    lockedStylePrompt:
      "Grave, atmospheric Bengali thriller narrator with low-register weight, deliberate pauses, and gripping dramatic tension",
    defaultSpeed: 0.9,
    accentColor: "#f87171",
    sampleLine:
      "রাতের নিস্তব্ধতায় হঠাৎ থেমে গেল পুরনো স্টেশনের ঘড়ির কাঁটা। আর ঠিক সেই মুহূর্তেই দরজার ওপাশ থেকে শোনা গেল অচেনা পায়ের শব্দ।",
  },
  {
    id: "ananya",
    baseVoiceId: "Aoede",
    name: "Ananya",
    subtitle: "Bangla Moral & Audiobook",
    category: "Bangla YouTube",
    gender: "Female",
    tone: "Warm, Poetic & Emotive",
    register: "Mezzo-Soprano",
    bestFor: "Bangla moral stories, life lessons, biography & audiobooks",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    lockedStylePrompt:
      "Warm, expressive Bengali female storyteller with compassionate emotional depth, poetic rhythm, and clear standard Bangla diction",
    defaultSpeed: 0.95,
    accentColor: "#f59e0b",
    sampleLine:
      "মানুষ যখন অহংকার ভুলে ক্ষমা করতে শেখে, তখন জীবনের সবচেয়ে কঠিন অধ্যায়ও ধীরে ধীরে নতুন আলোয় ভরে ওঠে।",
  },
  {
    id: "meghna",
    baseVoiceId: "Kore",
    name: "Meghna",
    subtitle: "Bangla Facts & Science Host",
    category: "Bangla YouTube",
    gender: "Female",
    tone: "Crisp, Smart & Articulate",
    register: "Alto",
    bestFor: "Bangla educational videos, space facts & tech explainers",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    lockedStylePrompt:
      "Crisp, intelligent Bengali infotainment presenter with clear articulation, curious tone, and clean studio cadence",
    defaultSpeed: 1.0,
    accentColor: "#2dd4bf",
    sampleLine:
      "আপনি কি জানেন, সূর্য প্রতি সেকেন্ডে প্রায় চল্লিশ লক্ষ টন ভর সরাসরি আলো এবং তাপশক্তিতে রূপান্তরিত করে?",
  },
  {
    id: "rohan",
    baseVoiceId: "Puck",
    name: "Rohan",
    subtitle: "Bangla Shorts & Tech Hook",
    category: "Bangla YouTube",
    gender: "Male",
    tone: "Punchy, Modern & Energetic",
    register: "Tenor",
    bestFor: "Bangla YouTube Shorts, Reels, gadget reviews & top-10 lists",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    lockedStylePrompt:
      "Dynamic, modern Bengali YouTube creator with brisk pacing, punchy emphasis on hooks, and lively conversational clarity",
    defaultSpeed: 1.05,
    accentColor: "#34d399",
    sampleLine:
      "শেষের তিন সেকেন্ড না দেখলে আপনি বিশ্বাসই করবেন না এই সাধারণ গ্যাজেটটা কী অসাধ্য সাধন করতে পারে!",
  },
  {
    id: "bangla_2d_golpo",
    baseVoiceId: "Fenrir",
    name: "Bangla 2d golpo",
    subtitle: "Bangladeshi Youth 2D Storyteller",
    category: "Bangla YouTube",
    gender: "Male",
    tone: "Warm, Lively & Colloquial",
    register: "Warm Baritone (28-32y)",
    bestFor: "Bangla 2D animated stories, আঞ্চলিক চলিত গল্প & emotional character dialogue",
    languageBadge: "Bangla Specialty",
    defaultLanguageLock: "bn",
    defaultTtsModel: "gemini-3.8-flash-lite-tts",
    lockedStylePrompt:
      "Warm, lively 28 to 32 year old Bangladeshi young man telling a personal childhood story like sitting beside a friend—intimate and conversational, never like a newsreader. Pronounce regional Bangladeshi colloquial Bangla words strictly as written (আছিলো, কইরা, আমাগো, পোলাপান, যাইতাম) without changing them to formal standard Bengali. Medium-slow unhurried pace with natural pauses after sentences and longer pauses at emotional moments. Dynamically shift tone with the mood—soft and heavy in sad lines, raised scolding or shouting energy in angry dialogue, light smile in happy lines, never monotone. Keep narration calm and act out quoted dialogue vividly (mother's scolding, father's gentle voice, child's pleading) within one consistent voice, with natural breaths and human warmth.",
    defaultSpeed: 0.9,
    defaultEmotion: "Conversational",
    defaultPauseMs: 700,
    defaultExpressionOverride: true,
    defaultStylePrompt:
      "Warm, lively 28 to 32 year old Bangladeshi young man telling a personal childhood story like sitting beside a friend—intimate and conversational, never like a newsreader. Pronounce regional Bangladeshi colloquial Bangla words strictly as written (আছিলো, কইরা, আমাগো, পোলাপান, যাইতাম) without changing them to formal standard Bengali. Medium-slow unhurried pace with natural pauses after sentences and longer pauses at emotional moments. Dynamically shift tone with the mood—soft and heavy in sad lines, raised scolding or shouting energy in angry dialogue, light smile in happy lines, never monotone. Keep narration calm and act out quoted dialogue vividly (mother's scolding, father's gentle voice, child's pleading) within one consistent voice, with natural breaths and human warmth.",
    accentColor: "#fb923c",
    sampleLine:
      "আমাগো বাড়ির পাশে একটা পুরান বটগাছ আছিলো। ছোটবেলায় আমরা পোলাপান সব ওইখানে খেলতে যাইতাম—আর মা দূর থেইকা কইরা ডাক দিত, \"এই, সন্ধ্যা হইছে, বাসায় আয় বলছি!\" ওই দিনগুলার কথা ভাবলে এখনো বুকটা কেমন জানি হাহাকার কইরা ওঠে।",
    referenceNote:
      "Fenrir voice · Conversational 28-32yo Bangladeshi regional colloquial storytelling & dialogue acting",
  },
  {
    id: "Fenrir",
    baseVoiceId: "Fenrir",
    name: "Fenrir",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Male",
    tone: "Deep & Authoritative",
    register: "Baritone",
    bestFor: "Wildlife documentaries, deep YouTube mysteries",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Deep, authoritative documentary narrator with steady studio baritone resonance",
    defaultSpeed: 0.95,
    accentColor: "#e09f3e",
    sampleLine: "Beneath seven miles of ocean pressure, light itself surrenders.",
  },
  {
    id: "Charon",
    baseVoiceId: "Charon",
    name: "Charon",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Male",
    tone: "Calm & Analytical",
    register: "Low Tenor",
    bestFor: "Video essays, science & facts explainers",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Calm, intellectual video essay narrator with measured studio delivery",
    defaultSpeed: 1.0,
    accentColor: "#60a5fa",
    sampleLine: "Every second, the sun converts four million tons of matter into light.",
  },
  {
    id: "Orus",
    baseVoiceId: "Orus",
    name: "Orus",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Male",
    tone: "Grave & Suspenseful",
    register: "Bass-Baritone",
    bestFor: "Suspense, true crime & dark thrillers",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Grave, low-register suspense storyteller with steady dramatic weight",
    defaultSpeed: 0.9,
    accentColor: "#f87171",
    sampleLine: "রাতের নিস্তব্ধতায় হঠাৎ থেমে গেল ঘড়ির কাঁটা।",
  },
  {
    id: "Puck",
    baseVoiceId: "Puck",
    name: "Puck",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Male",
    tone: "Energetic & Youthful",
    register: "Tenor",
    bestFor: "YouTube Shorts, rapid tech & commentary",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Energetic, youthful YouTube presenter with crisp conversational clarity",
    defaultSpeed: 1.05,
    accentColor: "#34d399",
    sampleLine: "Wait until you see what happens in the final three seconds.",
  },
  {
    id: "Aoede",
    baseVoiceId: "Aoede",
    name: "Aoede",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Female",
    tone: "Warm & Cinematic",
    register: "Mezzo-Soprano",
    bestFor: "Moral storytelling, audiobooks, memoirs",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Warm, cinematic storyteller with gentle expressive flow",
    defaultSpeed: 0.95,
    accentColor: "#f59e0b",
    sampleLine: "একটি ছোট্ট দয়া কখনো কখনো পুরো জীবন বদলে দেয়।",
  },
  {
    id: "Kore",
    baseVoiceId: "Kore",
    name: "Kore",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Female",
    tone: "Crisp & Articulate",
    register: "Alto",
    bestFor: "Educational channels, tutorials & infotainment",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Crisp, articulate educational host with balanced modern clarity",
    defaultSpeed: 1.0,
    accentColor: "#38bdf8",
    sampleLine: "Let's break down how modern acoustics shape studio sound.",
  },
  {
    id: "Zephyr",
    baseVoiceId: "Zephyr",
    name: "Zephyr",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Female",
    tone: "Bright & Engaging",
    register: "Soprano",
    bestFor: "Upbeat explainers, lifestyle & quick facts",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Bright, upbeat narrator with clean friendly studio energy",
    defaultSpeed: 1.05,
    accentColor: "#a78bfa",
    sampleLine: "Here are five surprising habits that sharpen focus.",
  },
  {
    id: "Leda",
    baseVoiceId: "Leda",
    name: "Leda",
    subtitle: "Gemini Core",
    category: "Gemini Core",
    gender: "Female",
    tone: "Poised & Gentle",
    register: "Contralto",
    bestFor: "History documentaries, calm nature narration",
    languageBadge: "EN / BN Core",
    defaultLanguageLock: "auto",
    lockedStylePrompt:
      "Poised, gentle documentary narrator with calm reflective cadence",
    defaultSpeed: 0.95,
    accentColor: "#fbbf24",
    sampleLine: "Across centuries of shifting sand, the observatory endured.",
  },
];

export const GEMINI_VOICES = STUDIO_VOICES;

export function findVoiceProfile(
  voiceOrPersonaId: string,
  extraVoices: VoiceProfile[] = []
): VoiceProfile {
  const combined = [...extraVoices, ...STUDIO_VOICES];
  return (
    combined.find(
      (v) =>
        v.id.toLowerCase() === voiceOrPersonaId.toLowerCase() ||
        v.name.toLowerCase() === voiceOrPersonaId.toLowerCase()
    ) || STUDIO_VOICES[0]
  );
}

export type EmotionOption =
  | "Natural"
  | "Dramatic"
  | "Warm"
  | "Energetic"
  | "Suspenseful"
  | "Conversational";

export const EMOTION_OPTIONS: EmotionOption[] = [
  "Natural",
  "Dramatic",
  "Warm",
  "Energetic",
  "Suspenseful",
  "Conversational",
];

export interface NichePreset {
  id: string;
  label: string;
  language: "English" | "Bengali";
  languageLock: LanguageLock;
  voiceId: string;
  emotion: EmotionOption;
  speed: number;
  pauseMs: number;
  ttsModel?: TtsModelId;
  shortsBeatMode?: boolean;
  broadcastMastering?: boolean;
  stylePrompt: string;
  sampleScript: string;
}

export const SHORTS_STORY_SAMPLE = `[hook] শুনছেন ভাই! রায়েদের দোকানের মাল একদম ভেজাল, আর ওজনেও চুরি করে! আমি নিজে ঠকেছি—ভুলেও কেউ ওর দোকান থেকে মাল নিয়েন না!

[story] ১০ বছরের পরিশ্রমে গড়া রায়েদের ব্যবসার সুনাম মাত্র দুই দিনেই ধুলোয় মিশে যাওয়ার জোগাড় হলো, প্রতিদ্বন্দ্বী আলভির ছড়ানো এই এক মিথ্যা গুজবে। অথচ ঠিক তিন দিন পর, কোনো ঝগড়া ছাড়াই আলভির নিজের দোকানটাই লজ্জায় বন্ধ হয়ে গেল—আর রায়েদের বিক্রি বেড়ে হলো দ্বিগুণ!

[suspense] কিভাবে? রায়েদ জানত, গুজবের জবাব ঝগড়া দিয়ে দিলে মানুষ উল্টো আপনাকেই দোষী ভাববে। সুনাম বাঁচাতে হলে আবেগ নয়—চাই অকাট্য প্রমাণ আর পাল্টা চমক। চুপচাপ সিসিটিভি ফুটেজ আর ভাড়াটে লোকের চ্যাট ফাঁস করে সবার সামনে সে প্রমাণ করল, তার প্রতিটি বস্তায় বরং দশ গ্রাম বেশিই আছে!

[quote] রবার্ট গ্রিনের বিখ্যাত বই The 48 Laws of Power-এর ৫ নম্বর সূত্র বলে: "So much depends on reputation. Guard it with your life."

[moral] অর্থাৎ আপনার সুনামই আপনার সবচেয়ে বড় পুঁজি। বুদ্ধি ও প্রমাণ দিয়ে এমন পাল্টা আঘাত হানুন, যেন শত্রুর মুখোশ খুলে যায়। কমেন্টে জানান, আপনার সাথেও কি কখনো এমন হয়েছে?`;

export const NICHE_PRESETS: NichePreset[] = [
  {
    id: "shorts_storyteller",
    label: "Viral Bangla Shorts Story (48 Laws / Moral)",
    language: "Bengali",
    languageLock: "bn_bilingual",
    voiceId: "subhajit",
    emotion: "Natural",
    speed: 1.0,
    pauseMs: 250,
    shortsBeatMode: true,
    broadcastMastering: true,
    stylePrompt:
      "Grounded Bengali YouTube Shorts storyteller delivering urgent hooks, poised narrative tension, crisp English quotes, and confident moral punch without shifting speaker identity",
    sampleScript: SHORTS_STORY_SAMPLE,
  },
  {
    id: "bangla_subhajit",
    label: "Subhajit · Bangla Documentary",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "subhajit",
    emotion: "Natural",
    speed: 0.95,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Grounded Bengali storyteller with steady deep baritone resonance and natural pauses",
    sampleScript:
      "বাঙালির পাতে ইলিশ মানেই এক অন্যরকম আবেগ। কিন্তু আপনি কি জানেন, জীবনের বেশিরভাগ সময় গভীর সমুদ্রে কাটালেও ডিম পাড়ার সময় হলেই ইলিশ ছুটে আসে মিঠা পানির নদীতে? প্রকৃতির এই অদ্ভুত যাত্রাপথ আজও বিজ্ঞানীদের অবাক করে।",
  },
  {
    id: "bangla_ashwat",
    label: "Ashwat · Bangla Nature & Facts",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "ashwat",
    emotion: "Natural",
    speed: 1.0,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Calm, pleasant Bengali narrator with smooth intellectual clarity and steady flow",
    sampleScript:
      "প্রকৃতির এক অদ্ভুত বিস্ময় হলো বাদুড়। অন্ধকারে চোখে না দেখলেও, শব্দতরঙ্গের প্রতিধ্বনি শুনে তারা নিখুঁতভাবে পথ খুঁজে নিতে পারে। আর এই বিশেষ ক্ষমতাই বিজ্ঞানী ও গবেষকদের কাছে আজও এক গভীর রহস্য।",
  },
  {
    id: "bangla_suspense",
    label: "Arjun · Bangla Mystery & Story",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "arjun",
    emotion: "Suspenseful",
    speed: 0.9,
    pauseMs: 1200,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Low-register Bengali thriller narrator with eerie pauses and gripping suspense",
    sampleScript:
      "বৃষ্টির রাত তখন গভীর। পুরনো স্টেশনের শেষ প্ল্যাটফর্মে দাঁড়িয়ে থাকা বৃদ্ধ ঘড়ি-মেরামতকারীর হাতে ছিল একটি বন্ধ পকেট ঘড়ি। ঠিক রাত বারোটায় হঠাৎ স্টেশনের আলো নিভে গেল, আর অন্ধকারের ভেতর থেকে ভেসে এল অচেনা পায়ের আওয়াজ।",
  },
  {
    id: "bangla_moral",
    label: "Ananya · Bangla Moral & Life Story",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "ananya",
    emotion: "Warm",
    speed: 0.95,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Warm, emotional Bengali storyteller with heartfelt phrasing and reflective ending",
    sampleScript:
      "মানুষ যখন অহংকার ভুলে অন্যকে ক্ষমা করতে শেখে, তখন জীবনের সবচেয়ে কঠিন অধ্যায়ও ধীরে ধীরে নতুন আলোয় ভরে ওঠে। একটি ছোট্ট সহানুভূতির কথা কখনো কখনো কারও পুরো পৃথিবী বদলে দিতে পারে।",
  },
  {
    id: "bangla_2d_golpo_preset",
    label: "Bangla 2d golpo · আঞ্চলিক 2D গল্প (Fenrir)",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "bangla_2d_golpo",
    emotion: "Conversational",
    speed: 0.9,
    pauseMs: 700,
    ttsModel: "gemini-3.8-flash-lite-tts",
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Warm, lively 28 to 32 year old Bangladeshi young man telling a personal childhood story like sitting beside a friend—intimate and conversational, never like a newsreader. Pronounce regional Bangladeshi colloquial Bangla words strictly as written (আছিলো, কইরা, আমাগো, পোলাপান, যাইতাম) without changing them to formal standard Bengali. Medium-slow unhurried pace with natural pauses after sentences and longer pauses at emotional moments. Dynamically shift tone with the mood—soft and heavy in sad lines, raised scolding or shouting energy in angry dialogue, light smile in happy lines, never monotone. Keep narration calm and act out quoted dialogue vividly (mother's scolding, father's gentle voice, child's pleading) within one consistent voice, with natural breaths and human warmth.",
    sampleScript:
      "আমাগো বাড়ির পাশে একটা পুরান বটগাছ আছিলো। ছোটবেলায় আমরা সব পোলাপান ওইখানে খেলতে যাইতাম, সারাদিন কতো দুষ্টামি কইরা বেড়াইতাম!\n\nমা দূর থেইকা রাগ কইরা চেঁচিয়ে ডাক দিত, \"এই, সন্ধ্যা হইছে, এখনি বাসায় আয় বলছি! নইলে আজকে তোর খবর আছে!\" তখন বাবা নরম গলায় বলত, \"আরে থাক না, আরেকটু খেলুক পোলাটা।\"\n\nআজও যখন সেই দিনগুলার কথা মনে পড়ে, মনটা ভীষণ ভারী হইয়া যায়।",
  },
  {
    id: "bangla_facts",
    label: "বাংলা তথ্যচিত্র · Bangla Facts & Info",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "Fenrir",
    emotion: "Dramatic",
    speed: 1.0,
    pauseMs: 700,
    ttsModel: "gemini-3.8-flash-lite-tts",
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Clear, authoritative Bengali documentary narrator with crisp standard Bangla pronunciation, intriguing inflection, and steady YouTube pacing",
    sampleScript:
      "সুন্দরবনের গভীর জঙ্গলে এখনো এমন কিছু প্রাকৃতিক রহস্য লুকিয়ে আছে, যা বিজ্ঞানীদের অবাক করে দেয়। জোয়ারের সময় যখন পুরো বন পানির নিচে তলিয়ে যায়, তখন এখানকার গাছগুলোর শ্বাসমূল বাতাস থেকে সরাসরি অক্সিজেন সংগ্রহ করে টিকে থাকে। প্রকৃতির এই অবিশ্বাস্য কৌশল পৃথিবীর আর কোথাও দেখা যায় না।",
  },
  {
    id: "bangla_story",
    label: "Suspense & Moral Story (Orus)",
    language: "Bengali",
    languageLock: "bn",
    voiceId: "Orus",
    emotion: "Suspenseful",
    speed: 0.9,
    pauseMs: 1200,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Evocative Bengali storyteller with low-register suspense, emotive pauses before twists, and warm reflective tone for the moral",
    sampleScript:
      "বৃষ্টির রাত তখন গভীর। পুরনো স্টেশনের শেষ প্ল্যাটফর্মে দাঁড়িয়ে থাকা বৃদ্ধ ঘড়ি-মেরামতকারীর হাতে ছিল একটি বন্ধ পকেট ঘড়ি। তিনি জানতেন, সময় কখনো কারও জন্য থেমে থাকে না—তবু মানুষ যখন অহংকার ভুলে ক্ষমা করতে শেখে, তখন জীবনের সবচেয়ে কঠিন অধ্যায়ও নতুন আলোয় ভরে ওঠে।",
  },
  {
    id: "wildlife",
    label: "Wildlife Documentary (EN)",
    language: "English",
    languageLock: "en",
    voiceId: "Fenrir",
    emotion: "Dramatic",
    speed: 0.9,
    pauseMs: 1200,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Deep, awe-inspiring wildlife documentary narrator with poised cadence, hushed tension, and cinematic pauses",
    sampleScript:
      "As twilight settles over the Sundarbans mangrove labyrinth, the rising tide erases every footprint left along the mudbanks. Somewhere behind the dense wall of roots, a Royal Bengal tiger pauses—listening to the faintest ripple across the water before stepping silently into the dusk.",
  },
  {
    id: "explainer",
    label: "Facts & Explainer (EN)",
    language: "English",
    languageLock: "en",
    voiceId: "Charon",
    emotion: "Conversational",
    speed: 1.05,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    stylePrompt:
      "Crisp, curious YouTube science explainer with clear emphasis on key revelations and steady modern pacing",
    sampleScript:
      "Have you ever wondered why an airplane window has a tiny pinhole near the bottom? It isn't a manufacturing flaw—it's a critical breather hole engineered to equalize cabin air pressure across three acrylic panes, keeping the outer structural window safe at thirty-six thousand feet.",
  },
];

export const QUICK_STYLE_SNIPPETS: { label: string; prompt: string }[] = [
  {
    label: "বাংলা 2D গল্প (আঞ্চলিক ও জীবন্ত)",
    prompt:
      "Warm, lively 28 to 32 year old Bangladeshi young man telling a personal childhood story like sitting beside a friend—intimate and conversational, never like a newsreader. Pronounce regional Bangladeshi colloquial Bangla words strictly as written (আছিলো, কইরা, আমাগো, পোলাপান, যাইতাম) without changing them to formal standard Bengali. Medium-slow unhurried pace with natural pauses after sentences and longer pauses at emotional moments. Dynamically shift tone with the mood—soft and heavy in sad lines, raised scolding or shouting energy in angry dialogue, light smile in happy lines, never monotone. Keep narration calm and act out quoted dialogue vividly (mother's scolding, father's gentle voice, child's pleading) within one consistent voice, with natural breaths and human warmth.",
  },
  {
    label: "বাংলা তথ্যচিত্র (Authoritative)",
    prompt:
      "Clear, authoritative Bengali documentary narrator with crisp standard Bangla pronunciation, intriguing inflection, and steady YouTube pacing",
  },
  {
    label: "Documentary Baritone",
    prompt: "Deep, calm documentary narrator with dramatic pauses and warm studio resonance",
  },
  {
    label: "Fast YouTube Hook",
    prompt: "Punchy, high-retention YouTube narrator with crisp articulation and energetic hooks",
  },
  {
    label: "Midnight Thriller",
    prompt: "Hushed, low-register suspense narrator with deliberate pauses and eerie tension",
  },
  {
    label: "Bangla Info Host",
    prompt: "Clear, engaging standard Bengali narrator with expressive modulation for educational YouTube videos",
  },
  {
    label: "গভীর রহস্য (Deep Mystery)",
    prompt:
      "Drop into a darker, intense suspenseful tone with deliberate pauses before revealing the twist",
  },
  {
    label: "আবেগঘন গল্প (Warm & Emotional)",
    prompt:
      "Speak with warm, heartfelt emotion and gentle reflective phrasing",
  },
  {
    label: "ফিসফিসে টোন (Hushed Whisper)",
    prompt:
      "Use a hushed, low-volume intimate whisper-like delivery for eerie midnight atmosphere",
  },
];

export const LONG_MULTICHUNK_SAMPLE = `সুন্দরবনের গভীর জঙ্গলে এখনো এমন কিছু প্রাকৃতিক রহস্য লুকিয়ে আছে, যা বিজ্ঞানীদের অবাক করে দেয়। জোয়ারের সময় যখন পুরো বন পানির নিচে তলিয়ে যায়, তখন এখানকার গাছগুলোর শ্বাসমূল বাতাস থেকে সরাসরি অক্সিজেন সংগ্রহ করে টিকে থাকে।

সবচেয়ে আশ্চর্যের বিষয় হলো এই অঞ্চলের জোয়ার-ভাটার ছন্দ। দিনে দুবার করে বিশাল জলরাশি বনের ভেতর ঢুকে পড়ে এবং পুরো বাস্তুতন্ত্রকে নতুন করে সাজিয়ে দিয়ে আবার ফিরে যায়। এই পরিবেশে টিকে থাকার জন্য প্রতিটি প্রাণী নিজেদের শরীর ও অভ্যাসকে প্রকৃতির সাথে মানিয়ে নিয়েছে।

আর ঠিক এই কারণেই সুন্দরবন কেবল একটি বন নয়—এটি পৃথিবীর সবচেয়ে অনন্য প্রাকৃতিক বিস্ময়গুলোর একটি, যা যুগের পর যুগ ধরে মানুষকে মুগ্ধ করে চলেছে।`;

export const LONG_MULTICHUNK_EN_SAMPLE = `Welcome back. Today we are looking at one of the quietest yet most extraordinary engineering feats ever launched beyond Earth: the Voyager Golden Record.

Back in 1977, long before the modern internet existed, a small team led by Carl Sagan was given just six weeks to assemble a time capsule representing all of humanity. They pressed greetings in fifty-five languages—including Bengali and English—alongside Bach, Chuck Berry, whale songs, and the sound of rain onto a gold-plated copper disc.

More than forty-eight years later, Voyager 1 is drifting over fifteen billion miles away in interstellar space. Its cameras have long since gone dark, and its plutonium power source fades slightly each year. Yet the Golden Record remains completely intact—designed to survive for a billion years as our quietest message in a cosmic bottle.`;

export type VideoFormatType = "shorts" | "long";
export type VideoDurationBucket = "under_1m" | "1_to_2m" | "2_to_3m" | "3_plus_m";

export interface VideoFormatDurationProfile {
  format: VideoFormatType;
  duration: VideoDurationBucket;
  buttonLabel: string;
  badgeText?: string;
  tip: string;
  emotion: EmotionOption;
  speed: number;
  pauseMs: number;
  shortsBeatMode: boolean;
  broadcastMastering: boolean;
  expressionOverride: boolean;
  stylePrompt: string;
}

export const VIDEO_FORMAT_PROFILES: VideoFormatDurationProfile[] = [
  {
    format: "shorts",
    duration: "under_1m",
    buttonLabel: "< 1 Min (45–60s)",
    badgeText: "Viral Best",
    tip: "Fast hook energy, tight pauses (0.25s), crisp mobile EQ for maximum Shorts swipe-retention.",
    emotion: "Dramatic",
    speed: 1.05,
    pauseMs: 250,
    shortsBeatMode: false,
    broadcastMastering: true,
    expressionOverride: true,
    stylePrompt:
      "Punchy, intriguing Bengali documentary narrator with crisp mobile clarity, fast opening hook energy, and tight high-retention pacing",
  },
  {
    format: "shorts",
    duration: "1_to_2m",
    buttonLabel: "1–2 Min",
    tip: "Balanced Shorts mystery pace (1.00x, 0.4s pause) with crisp mobile broadcast clarity.",
    emotion: "Dramatic",
    speed: 1.0,
    pauseMs: 400,
    shortsBeatMode: false,
    broadcastMastering: true,
    expressionOverride: true,
    stylePrompt:
      "Engaging Bengali wildlife and mystery Shorts narrator with steady curiosity, crisp articulation, and tight retention pacing",
  },
  {
    format: "shorts",
    duration: "2_to_3m",
    buttonLabel: "2–3 Min (Max Shorts)",
    tip: "Max YouTube Shorts limit (3m): gripping suspenseful tone at 1.00x with natural breathing so long Shorts never feel rushed.",
    emotion: "Suspenseful",
    speed: 1.0,
    pauseMs: 400,
    shortsBeatMode: false,
    broadcastMastering: false,
    expressionOverride: true,
    stylePrompt:
      "Gripping Bengali wildlife and mystery documentary narrator maintaining steady suspenseful curiosity and one uniform tone across a 2 to 3 minute Shorts story",
  },
  {
    format: "long",
    duration: "1_to_2m",
    buttonLabel: "1–2 Min",
    tip: "Crisp 16:9 mini-documentary: Dramatic authority at 1.00x with natural 0.7s scene pauses.",
    emotion: "Dramatic",
    speed: 1.0,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    expressionOverride: true,
    stylePrompt:
      "Clear, authoritative Bengali documentary narrator with crisp standard Bangla pronunciation, intriguing inflection, and steady YouTube pacing",
  },
  {
    format: "long",
    duration: "2_to_3m",
    buttonLabel: "2–3 Min",
    badgeText: "Doc Best",
    tip: "Ideal 16:9 documentary pacing: Dramatic baritone at 0.95x with warm natural pauses (0.7s) and steady single tone.",
    emotion: "Dramatic",
    speed: 0.95,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    expressionOverride: true,
    stylePrompt:
      "Grounded, cinematic Bengali wildlife and mystery documentary narrator with deep steady authority, intriguing inflection, and one consistent tone throughout",
  },
  {
    format: "long",
    duration: "3_plus_m",
    buttonLabel: "3–5+ Min (Deep Doc)",
    tip: "Unhurried deep-dive documentary: Natural steady tone at 0.95x so 5+ min narration stays effortless and uniform.",
    emotion: "Natural",
    speed: 0.95,
    pauseMs: 700,
    shortsBeatMode: false,
    broadcastMastering: false,
    expressionOverride: false,
    stylePrompt:
      "Clear, authoritative Bengali documentary narrator with crisp standard Bangla pronunciation and unhurried cinematic rhythm",
  },
];

export function getVideoFormatProfile(
  format: VideoFormatType,
  duration: VideoDurationBucket
): VideoFormatDurationProfile {
  const exact = VIDEO_FORMAT_PROFILES.find(
    (p) => p.format === format && p.duration === duration
  );
  if (exact) return exact;
  return (
    VIDEO_FORMAT_PROFILES.find((p) => p.format === format) ||
    VIDEO_FORMAT_PROFILES[0]
  );
}

