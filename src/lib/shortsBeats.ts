import { splitScriptIntoChunks } from "./audioEngine";

export type BeatRole =
  | "hook"
  | "curiosity"
  | "story"
  | "dialogue"
  | "fact"
  | "suspense"
  | "twist"
  | "whisper"
  | "quote"
  | "moral"
  | "default";

export interface ScriptBeat {
  role: BeatRole;
  text: string;
  isEnglishQuote: boolean;
}

export const BEAT_TAGS: {
  role: Exclude<BeatRole, "default">;
  tag: string;
  label: string;
  hint: string;
}[] = [
  { role: "hook", tag: "[hook]", label: "+ Hook", hint: "Opening attention grabber" },
  { role: "curiosity", tag: "[curiosity]", label: "+ Curiosity", hint: "Wonder or question hook" },
  { role: "story", tag: "[story]", label: "+ Story", hint: "Steady main narration" },
  {
    role: "dialogue",
    tag: "[dialogue]",
    label: "+ Dialogue",
    hint: "Character speech inside quotes (অন্যের কথা)",
  },
  { role: "fact", tag: "[fact]", label: "+ Fact", hint: "Crisp scientific/number fact" },
  { role: "suspense", tag: "[suspense]", label: "+ Suspense", hint: "Rising danger or mystery" },
  { role: "twist", tag: "[twist]", label: "+ Twist", hint: "Sudden reveal or turning point" },
  { role: "whisper", tag: "[whisper]", label: "+ Whisper", hint: "Hushed eerie close-up" },
  { role: "quote", tag: "[quote]", label: "+ Quote", hint: "Authoritative book/EN quote" },
  { role: "moral", tag: "[moral]", label: "+ Moral", hint: "Closing takeaway & CTA" },
];

export const BEAT_ROLE_LABEL: Record<BeatRole, string> = {
  hook: "Hook",
  curiosity: "Curiosity",
  story: "Story",
  dialogue: "Dialogue",
  fact: "Fact",
  suspense: "Suspense",
  twist: "Twist",
  whisper: "Whisper",
  quote: "Quote",
  moral: "Moral",
  default: "Narration",
};

const ALL_BEAT_NAMES = "hook|curiosity|story|dialogue|fact|suspense|twist|whisper|quote|moral";
const TAG_REGEX = new RegExp(`\\[(${ALL_BEAT_NAMES})\\]`, "gi");

export function hasBeatTags(script: string): boolean {
  return new RegExp(`\\[(${ALL_BEAT_NAMES})\\]`, "i").test(script);
}

export function stripBeatTags(script: string): string {
  return script
    .replace(TAG_REGEX, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}

export function isPredominantlyEnglish(text: string): boolean {
  const latinChars = (text.match(/[a-zA-Z]/g) || []).length;
  const bengaliChars = (text.match(/[\u0980-\u09FF]/g) || []).length;
  if (latinChars < 6) return false;
  if (bengaliChars === 0) return true;
  return latinChars / (latinChars + bengaliChars) >= 0.58;
}

export const DOCUMENTARY_CHUNK_CHAR_LIMIT = 1450;
export const SHORTS_CHUNK_CHAR_LIMIT = 1200;

export function getChunkCharLimit(
  shortsBeatMode: boolean,
  strictVoiceLock = false
): number {
  if (strictVoiceLock || !shortsBeatMode) return DOCUMENTARY_CHUNK_CHAR_LIMIT;
  return SHORTS_CHUNK_CHAR_LIMIT;
}

/**
 * Parses a script containing optional beat markers
 * ([hook], [curiosity], [story], [dialogue], [fact], [suspense], [twist], [whisper], [quote], [moral])
 * into ordered synthesis beats with tags cleanly stripped so tags are never spoken aloud.
 * When strictVoiceLock is true, chunks strictly at large 1,450-char boundaries with one uniform style
 * so long 2–3+ minute voiceovers never drift voices mid-script.
 */
export function parseScriptIntoBeats(
  script: string,
  shortsBeatMode = false,
  maxChunkChars = getChunkCharLimit(shortsBeatMode),
  strictVoiceLock = false
): ScriptBeat[] {
  const cleaned = script.trim();
  if (!cleaned) return [];

  if (strictVoiceLock || (!shortsBeatMode && !hasBeatTags(cleaned))) {
    const plain = stripBeatTags(cleaned);
    const limit = strictVoiceLock
      ? Math.max(maxChunkChars, DOCUMENTARY_CHUNK_CHAR_LIMIT)
      : maxChunkChars;
    return splitScriptIntoChunks(plain, limit).map((chunk) => ({
      role: "default",
      text: chunk,
      isEnglishQuote: isPredominantlyEnglish(chunk),
    }));
  }

  const normalizedSource = hasBeatTags(cleaned)
    ? cleaned
    : autoTagShortsScript(cleaned);

  const rawSegments: ScriptBeat[] = [];
  const matcher = new RegExp(`\\[(${ALL_BEAT_NAMES})\\]`, "gi");
  let lastIndex = 0;
  let currentRole: BeatRole = "story";
  let match: RegExpExecArray | null;

  while ((match = matcher.exec(normalizedSource)) !== null) {
    const slice = normalizedSource.slice(lastIndex, match.index).trim();
    if (slice) {
      rawSegments.push({
        role: currentRole,
        text: slice,
        isEnglishQuote: currentRole === "quote" || isPredominantlyEnglish(slice),
      });
    }
    currentRole = match[1].toLowerCase() as BeatRole;
    lastIndex = matcher.lastIndex;
  }

  const tail = normalizedSource.slice(lastIndex).trim();
  if (tail) {
    rawSegments.push({
      role: currentRole,
      text: tail,
      isEnglishQuote: currentRole === "quote" || isPredominantlyEnglish(tail),
    });
  }

  // Merge adjacent segments sharing the same role & quote status
  const merged: ScriptBeat[] = [];
  for (const seg of rawSegments) {
    const cleanText = stripBeatTags(seg.text);
    if (!cleanText) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.role === seg.role &&
      prev.isEnglishQuote === seg.isEnglishQuote &&
      prev.text.length + 1 + cleanText.length <= maxChunkChars
    ) {
      prev.text = `${prev.text}\n${cleanText}`;
    } else {
      merged.push({
        role: seg.role,
        text: cleanText,
        isEnglishQuote: seg.isEnglishQuote,
      });
    }
  }

  // Preserve every expressive beat; only absorb tiny <45-char plain story slivers into adjacent narration
  const totalSpokenChars = merged.reduce((sum, b) => sum + b.text.length, 0);
  const stabilized: ScriptBeat[] = [];
  if (totalSpokenChars > 1200 && merged.length > 4) {
    for (let i = 0; i < merged.length; i++) {
      const curr = merged[i];
      const prev = stabilized[stabilized.length - 1];
      if (
        prev &&
        curr.role === "story" &&
        curr.text.length < 45 &&
        prev.role !== "dialogue" &&
        prev.role !== "quote" &&
        prev.text.length + 1 + curr.text.length <= maxChunkChars
      ) {
        prev.text = `${prev.text} ${curr.text}`;
      } else {
        stabilized.push({ ...curr });
      }
    }
  } else {
    stabilized.push(...merged);
  }

  const finalBeats: ScriptBeat[] = [];
  for (const beat of stabilized) {
    const subChunks = splitScriptIntoChunks(beat.text, maxChunkChars);
    for (const sub of subChunks) {
      finalBeats.push({
        role: beat.role,
        text: sub,
        isEnglishQuote: beat.isEnglishQuote,
      });
    }
  }

  return finalBeats;
}

const QUOTE_RX =
  /[“"][^”"]*[a-zA-Z]{3,}[^”"]*[”"]|\b(laws of power|robert greene|law \d+|quote)\b/i;

const TWIST_RX =
  /^(কিন্তু|অথচ|তবে|কিন্তু আসল|অথচ ঠিক|সবচেয়ে আশ্চর্যের|সবচেয়ে অবাক|মজার বিষয়|আসল সত্য|বিশ্বাসই করবেন না)|অবাক করা সত্য|আসল রহস্য হলো|পাল্টা চমক|মুখোশ খুলে|\b(however|actually|truth is|shockingly|surprisingly|instead|wait until)\b/i;

const WHISPER_RX =
  /ফিসফিস|নিঃশব্দে|নীরবে|পা টিপে|গোপনে|চুপচাপ|অন্ধকারে|নিস্তব্ধতায়|রাতের আঁধারে|চোখের আড়ালে|নিশ্বাস|\b(whisper|silently|quietly|hushed|midnight|shadow|tiptoe|eerie)\b/i;

const SUSPENSE_RX =
  /হঠাৎ|ঠিক তখনই|ভয়ঙ্কর|ভয়ানক|আতঙ্ক|বিপজ্জনক|চরম বিপন্ন|শিকার|মাংসখেকো|বিষাক্ত|মৃত্যু|ফাঁদ|প্রতিশোধ|ভৌতিক|রহস্য|অচেনা|সাবধান|গা ছমছম|\b(suddenly|deadly|mystery|predator|danger|venom|trap|revenge|terrifying|haunting)\b/i;

const CURIOSITY_RX =
  /আপনি কি জানেন|জানেন কি|কখনো ভেবেছেন|কল্পনা করুন|ভাবুন তো|কিভাবে|কেন এমন|কীভাবে|\?\s*$|\b(did you know|have you ever|imagine|how does|why do|wonder)\b/i;

const FACT_RX =
  /\d+|শতাংশ|কিলোমিটার|মিটার|গ্রাম|টোন|লক্ষ|কোটি|হাজার|শতাব্দী|ডিগ্রি|বিজ্ঞানী|গবেষণা|গবেষক|আবিষ্কার|প্রমাণিত|বৈজ্ঞানিক|বিবর্তন|প্রজাতি|ইতিহাস|\b(percent|million|billion|thousand|scientist|research|discovered|species|evolution|ancient|years ago)\b/i;

const MORAL_CTA_RX =
  /অর্থাৎ|শিক্ষা|মনে রাখবেন|সবচেয়ে বড় পুঁজি|সাথেই থাকুন|সাবস্ক্রাইব|কমেন্টে|ফলো|শেয়ার|লাইক|কৃতজ্ঞ|\b(comment|follow|subscribe|lesson|remember|in short|share)\b/i;

type RawBeatUnit = {
  text: string;
  paraIdx: number;
  isDialogue: boolean;
};

type TaggedSentence = {
  role: Exclude<BeatRole, "default">;
  text: string;
  paraIdx: number;
};

const QUOTED_SPEECH_GLOBAL_RX =
  /(?:"[^"\n]{4,}"|“[^”\n]{4,}”|‘[^’\n]{4,}’|«[^»\n]{4,}»)[।.!?]*/g;

const COLON_SPEECH_RX =
  /^([\s\S]*?(?:বলল|বললেন|বলে উঠল|বলে উঠলেন|জিজ্ঞাসা করল|জিজ্ঞাসা করলেন|উত্তর দিল|উত্তর দিলেন|ডেকে বলল|চিৎকার করে বলল|ফিসফিস করে বলল|কইল|said|asked|replied|whispered|shouted)\s*:)\s+(.{4,})$/i;

function splitDialogueUnitsFromSentence(
  sentence: string,
  paraIdx: number
): RawBeatUnit[] {
  const quoteMatches = [...sentence.matchAll(QUOTED_SPEECH_GLOBAL_RX)];
  if (quoteMatches.length > 0) {
    const out: RawBeatUnit[] = [];
    let cursor = 0;
    for (const m of quoteMatches) {
      const idx = m.index ?? 0;
      const before = sentence.slice(cursor, idx).trim();
      if (before) {
        out.push({ text: before, paraIdx, isDialogue: false });
      }
      const quoteText = m[0].trim();
      if (quoteText) {
        out.push({ text: quoteText, paraIdx, isDialogue: true });
      }
      cursor = idx + m[0].length;
    }
    const tail = sentence.slice(cursor).trim();
    if (tail) {
      out.push({ text: tail, paraIdx, isDialogue: false });
    }
    return out.length > 0 ? out : [{ text: sentence, paraIdx, isDialogue: false }];
  }

  const colonMatch = sentence.match(COLON_SPEECH_RX);
  if (colonMatch) {
    return [
      { text: colonMatch[1].trim(), paraIdx, isDialogue: false },
      { text: colonMatch[2].trim(), paraIdx, isDialogue: true },
    ];
  }

  return [{ text: sentence, paraIdx, isDialogue: false }];
}

function classifySentenceRole(
  unit: RawBeatUnit,
  nextUnit: RawBeatUnit | undefined,
  globalIdx: number,
  totalSentences: number,
  paraIdx: number,
  totalParas: number
): Exclude<BeatRole, "default"> {
  const sentence = unit.text;

  // Spoken character dialogue inside quotes or after speech colon
  if (unit.isDialogue) {
    if (isPredominantlyEnglish(sentence) || QUOTE_RX.test(sentence)) {
      return "quote";
    }
    return "dialogue";
  }

  const isFirst = globalIdx === 0;
  const isLast = globalIdx === totalSentences - 1;
  const isNearEnd = globalIdx >= Math.max(1, totalSentences - 2);
  const isShortDialogueLeadIn =
    Boolean(nextUnit?.isDialogue) && sentence.length <= 45 && /[,:]$/.test(sentence);

  if (isFirst && !isShortDialogueLeadIn) {
    return "hook";
  }

  if (isPredominantlyEnglish(sentence) || QUOTE_RX.test(sentence)) {
    return "quote";
  }

  if (isLast && (MORAL_CTA_RX.test(sentence) || totalSentences >= 4)) {
    return "moral";
  }
  if (isNearEnd && MORAL_CTA_RX.test(sentence)) {
    return "moral";
  }

  if (WHISPER_RX.test(sentence) && sentence.length <= 160) {
    return "whisper";
  }

  if (TWIST_RX.test(sentence)) {
    return "twist";
  }

  if (SUSPENSE_RX.test(sentence)) {
    return "suspense";
  }

  if (CURIOSITY_RX.test(sentence)) {
    return "curiosity";
  }

  if (FACT_RX.test(sentence)) {
    return "fact";
  }

  if (paraIdx === totalParas - 1 && totalParas >= 3 && MORAL_CTA_RX.test(sentence)) {
    return "moral";
  }

  return "story";
}

/**
 * Automatically structures a full Bengali/English story into expressive YouTube narrative beats
 * ([hook], [curiosity], [story], [dialogue], [fact], [suspense], [twist], [whisper], [quote], [moral])
 * inspecting paragraph, sentence, and quoted character dialogue turns without altering any spoken words.
 */
export function autoTagShortsScript(rawScript: string): string {
  const clean = stripBeatTags(rawScript);
  if (!clean) return "";

  const paragraphs = clean
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Split long paragraphs into sentences (preserving closing quote marks with their sentence)
  // and isolate quoted character dialogue from narrator lead-ins.
  const rawUnits: RawBeatUnit[] = [];
  paragraphs.forEach((para, paraIdx) => {
    const sentences = (
      para.match(/[^.!?।\n]+[.!?।]+["”’'»)]*\s*|[^.!?।\n]+$/g) || [para]
    )
      .map((s) => s.trim())
      .filter(Boolean);

    const sentenceList = sentences.length > 0 ? sentences : [para];

    for (const s of sentenceList) {
      const subUnits = splitDialogueUnitsFromSentence(s, paraIdx);
      for (const unit of subUnits) {
        // Attach tiny non-dialogue fragments (<18 chars) to previous non-dialogue unit
        const prev = rawUnits[rawUnits.length - 1];
        if (
          prev &&
          prev.paraIdx === paraIdx &&
          !prev.isDialogue &&
          !unit.isDialogue &&
          unit.text.length < 18
        ) {
          prev.text = `${prev.text} ${unit.text}`;
        } else {
          rawUnits.push(unit);
        }
      }
    }
  });

  if (rawUnits.length === 1) {
    return rawUnits[0].isDialogue
      ? `[dialogue] ${rawUnits[0].text}`
      : `[hook] ${rawUnits[0].text}`;
  }

  const classified: TaggedSentence[] = rawUnits.map((unit, idx) => ({
    role: classifySentenceRole(
      unit,
      rawUnits[idx + 1],
      idx,
      rawUnits.length,
      unit.paraIdx,
      paragraphs.length
    ),
    text: unit.text,
    paraIdx: unit.paraIdx,
  }));

  // Group adjacent sentences with identical beat role
  const grouped: Array<{ role: Exclude<BeatRole, "default">; text: string }> = [];
  for (const item of classified) {
    const prev = grouped[grouped.length - 1];
    if (
      prev &&
      prev.role === item.role &&
      prev.text.length + 1 + item.text.length <= 650
    ) {
      prev.text = `${prev.text} ${item.text}`;
    } else {
      grouped.push({ role: item.role, text: item.text });
    }
  }

  // Smooth out micro-flickers: on longer scripts (>900 chars), absorb short <100-char mid-story detours
  // (other than hook/dialogue/quote/moral) so beats stay sustained and vocal timbre doesn't jump.
  const flickerLimit = clean.length > 900 ? 105 : 40;
  const smoothed: Array<{ role: Exclude<BeatRole, "default">; text: string }> = [];
  for (let i = 0; i < grouped.length; i++) {
    const curr = grouped[i];
    const prev = smoothed[smoothed.length - 1];
    const next = grouped[i + 1];
    const isProtected =
      curr.role === "hook" ||
      curr.role === "dialogue" ||
      curr.role === "quote" ||
      curr.role === "moral";

    if (
      prev &&
      next &&
      prev.role === next.role &&
      !isProtected &&
      curr.text.length < flickerLimit &&
      prev.text.length + 1 + curr.text.length + 1 + next.text.length <= 720
    ) {
      prev.text = `${prev.text} ${curr.text} ${next.text}`;
      i++;
      continue;
    }
    if (prev && prev.role === curr.role && prev.text.length + 1 + curr.text.length <= 720) {
      prev.text = `${prev.text} ${curr.text}`;
    } else {
      smoothed.push({ ...curr });
    }
  }

  return smoothed.map((b) => `[${b.role}] ${b.text}`).join("\n\n");
}
