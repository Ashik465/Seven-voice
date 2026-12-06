import "dotenv/config";
import express from "express";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === "production";

const VALID_VOICES = new Set([
  "Charon",
  "Fenrir",
  "Orus",
  "Kore",
  "Puck",
  "Aoede",
  "Zephyr",
  "Leda",
]);

function getConfiguredGeminiApiKeys(): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];

  const addKey = (val: string | undefined) => {
    const trimmed = typeof val === "string" ? val.trim() : "";
    if (!trimmed || trimmed === "MY_GEMINI_API_KEY" || trimmed.startsWith("OPTIONAL_")) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  };

  addKey(process.env.GEMINI_API_KEY);

  const extraEnvNames = Object.keys(process.env)
    .filter(
      (name) =>
        name !== "GEMINI_API_KEY" &&
        (/^GEMINI_API_KEY(_|\d|$)/i.test(name) ||
          /^(CUSTOM_GEMINI_API_KEY|GOOGLE_GEMINI_API_KEY|BACKUP_GEMINI_API_KEY)(_|\d|$)/i.test(
            name
          ))
    )
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  for (const name of extraEnvNames) {
    addKey(process.env[name]);
  }

  return keys;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      timeout: 32000,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getGeminiClients(): Array<{ slot: number; client: GoogleGenAI }> {
  const keys = getConfiguredGeminiApiKeys();
  if (keys.length === 0) {
    const err = new Error(
      "GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets to enable speech synthesis and audio analysis."
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 500;
    err.code = "MISSING_API_KEY";
    throw err;
  }

  return keys.map((key, idx) => ({
    slot: idx,
    client: createGeminiClient(key),
  }));
}

interface ParsedApiError {
  status: number;
  code: string;
  message: string;
  details?: string;
  retryAfterSeconds?: number;
}

const modelCooldownUntil = new Map<string, number>();

function isModelInCooldown(slot: number, model: string): boolean {
  const key = `${slot}:${model}`;
  const until = modelCooldownUntil.get(key);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(key);
    return false;
  }
  return true;
}

function markModelCooldown(slot: number, model: string, status: number, details?: string): void {
  const key = `${slot}:${model}`;
  if (status === 404) {
    modelCooldownUntil.set(key, Date.now() + 60 * 60 * 1000);
    return;
  }
  if (status === 408 || status === 504) {
    modelCooldownUntil.set(key, Date.now() + 20 * 1000);
    return;
  }
  if (status === 429) {
    const lower = (details || "").toLowerCase();
    const isDaily =
      lower.includes("per day") ||
      lower.includes("perday") ||
      lower.includes("generaterequestsperday");
    // Skip daily-exhausted (keySlot, model) for 15 minutes (or 30s for transient RPM limits)
    modelCooldownUntil.set(key, Date.now() + (isDaily ? 15 * 60 * 1000 : 30 * 1000));
  }
}

function classifyGeminiError(err: unknown): ParsedApiError {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown upstream error";
  const statusHint =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: number }).status)
      : typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
  const codeHint =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: string }).code)
      : "";

  if (codeHint === "MISSING_API_KEY") {
    return {
      status: 500,
      code: "MISSING_API_KEY",
      message: rawMessage,
    };
  }

  const lower = rawMessage.toLowerCase();

  if (
    statusHint === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("quota")
  ) {
    const isDailyLimit =
      lower.includes("per day") ||
      lower.includes("perday") ||
      lower.includes("requests per day") ||
      lower.includes("generaterequestsperday");

    const retryMatch = rawMessage.match(/retry in\s+([0-9hms.]+)/i);
    const retryHint = retryMatch ? retryMatch[1] : null;
    const modelMatch = rawMessage.match(/model:\s*([a-zA-Z0-9._-]+)/i);
    const modelLabel = modelMatch ? modelMatch[1] : "Gemini TTS";

    if (isDailyLimit) {
      return {
        status: 429,
        code: "DAILY_QUOTA_EXCEEDED",
        message: retryHint
          ? `Free-tier daily quota for ${modelLabel} is exhausted. Retry in ${retryHint} or attach a billing-enabled API key in Settings > Secrets.`
          : `Free-tier daily quota for ${modelLabel} is exhausted for today. Wait for the daily reset or attach a billing-enabled API key in Settings > Secrets.`,
        details: rawMessage,
      };
    }

    return {
      status: 429,
      code: "RATE_LIMITED",
      message:
        "Gemini API rate limit reached. Wait 20–30 seconds before retrying, or shorten very long scripts.",
      details: rawMessage,
      retryAfterSeconds: 20,
    };
  }

  if (
    statusHint === 403 ||
    lower.includes("permission_denied") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid")
  ) {
    return {
      status: 403,
      code: "INVALID_API_KEY",
      message:
        "The Gemini API rejected the configured key. Verify your API key in the Settings > Secrets panel.",
      details: rawMessage,
    };
  }

  if (statusHint === 404 || lower.includes("not_found")) {
    return {
      status: 404,
      code: "MODEL_NOT_FOUND",
      message: `Requested Gemini model was unavailable: ${rawMessage}`,
      details: rawMessage,
    };
  }

  if (statusHint === 503 || lower.includes("unavailable") || lower.includes("high demand")) {
    return {
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message:
        "Gemini is experiencing temporary high demand right now. Please wait a few seconds and try again.",
      details: rawMessage,
    };
  }

  if (
    statusHint === 408 ||
    statusHint === 504 ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("etimedout") ||
    lower.includes("econnreset") ||
    lower.includes("abort")
  ) {
    return {
      status: 504,
      code: "UPSTREAM_TIMEOUT",
      message:
        "Gemini TTS took too long to respond on this request. Try again or keep chunks shorter.",
      details: rawMessage,
    };
  }

  return {
    status: statusHint >= 400 && statusHint < 600 ? statusHint : 502,
    code: "UPSTREAM_ERROR",
    message: rawMessage || "Gemini request failed. Please try again.",
    details: rawMessage,
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2, baseDelayMs = 900): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const parsed = classifyGeminiError(err);
      const retryable = parsed.status === 503 || parsed.status === 500;
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
    }
  }
  throw lastErr;
}

function buildPaceDescriptor(speed: number): string {
  if (speed <= 0.85) return "slow, deliberate, cinematic";
  if (speed <= 0.95) return "slightly measured and unhurried";
  if (speed <= 1.05) return "natural steady";
  if (speed <= 1.15) return "brisk and engaging";
  return "energetic and fast-paced";
}

function detectScriptLanguage(
  text: string,
  languageLock: unknown
): "bn" | "bn_bilingual" | "en" {
  if (languageLock === "bn_bilingual") return "bn_bilingual";
  if (languageLock === "bn") return "bn";
  if (languageLock === "en") return "en";
  return /[\u0980-\u09FF]/.test(text) ? "bn" : "en";
}

function buildBeatDirectionCue(beatRole: unknown): string | null {
  switch (String(beatRole || "").toLowerCase()) {
    case "hook":
      return "High-energy YouTube opening hook: crisp, bright vocal attack, urgent upbeat punch, and strong rising emphasis on key hook words so viewers stay hooked";
    case "curiosity":
      return "Curious, intriguing wonder: warm inquisitive tone with noticeable upward questioning inflection like sharing a fascinating mystery";
    case "story":
      return "Smooth, grounded storytelling tone: calm natural warmth, steady balanced cadence, and relaxed narrative flow";
    case "dialogue":
      return "Expressive character dialogue acting: deliver the quoted speech with vivid live conversational emotion—urgency, surprise, or confrontation—clearly acting the spoken line apart from calm narration";
    case "fact":
      return "Crisp, authoritative documentary anchor tone: sharp confident articulation emphasizing key numbers, names, and scientific facts";
    case "suspense":
      return "Dark, tense suspense tone: drop lower in register, slow down deliberately, stretch suspenseful words slightly, and build eerie dramatic tension";
    case "twist":
      return "Sudden dramatic reveal: sharp surprised vocal lift followed by impactful, stunned emphasis on the unexpected turning point";
    case "whisper":
      return "Hushed, close-mic intimate whisper: lower volume noticeably into a soft, breathy, secret midnight whisper right near the microphone";
    case "quote":
      return "Poised, authoritative quote delivery: measured gravitas, formal clarity, and deliberate reflective pacing";
    case "moral":
      return "Warm, uplifting closing takeaway: heartfelt conviction, sincere emphasis, and inviting YouTube call-to-action energy";
    default:
      return null;
  }
}

function getBeatSpeedDelta(beatRole: unknown): number {
  switch (String(beatRole || "").toLowerCase()) {
    case "hook":
      return 0.06;
    case "twist":
      return 0.04;
    case "dialogue":
      return 0.03;
    case "curiosity":
    case "fact":
      return 0.02;
    case "moral":
      return -0.02;
    case "quote":
      return -0.06;
    case "suspense":
      return -0.09;
    case "whisper":
      return -0.1;
    default:
      return 0;
  }
}

function parseSampleRate(mimeType: string | undefined, audioBytes?: Buffer): number {
  if (
    audioBytes &&
    audioBytes.byteLength >= 28 &&
    audioBytes.toString("ascii", 0, 4) === "RIFF" &&
    audioBytes.toString("ascii", 8, 12) === "WAVE"
  ) {
    const wavRate = audioBytes.readUInt32LE(24);
    if (Number.isFinite(wavRate) && wavRate >= 8000 && wavRate <= 96000) {
      return wavRate;
    }
  }
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return 24000;
}

const recentTtsAttempts: string[] = [];
function pushTtsDiagnostic(entry: string): void {
  recentTtsAttempts.unshift(`${new Date().toISOString().slice(11, 19)} ${entry}`);
  if (recentTtsAttempts.length > 15) recentTtsAttempts.length = 15;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "35mb" }));

  // Health endpoint
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      ttsModel: "gemini-3.8-flash-lite-tts",
      analysisModel: "gemini-4-hydrogen",
      configuredKeys: getConfiguredGeminiApiKeys().length,
      recentTtsAttempts,
    });
  });

  const PUBLIC_PREVIEW_DIR = path.resolve(__dirname, "public", "assets", "voice-previews");
  const DIST_PREVIEW_DIR = path.resolve(__dirname, "dist", "assets", "voice-previews");

  function findSavedPreviewPath(safeId: string): string | null {
    for (const dir of [PUBLIC_PREVIEW_DIR, DIST_PREVIEW_DIR]) {
      const candidate = path.join(dir, `${safeId}.mp3`);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  async function encodeAudioToMp3Buffer(
    rawAudio: Buffer,
    sampleRate = 24000,
    bitrate = "192k"
  ): Promise<Buffer> {
    const isRiffWav =
      rawAudio.byteLength >= 44 &&
      rawAudio.subarray(0, 4).toString("ascii") === "RIFF" &&
      rawAudio.subarray(8, 12).toString("ascii") === "WAVE";

    const id = crypto.randomUUID();
    const inputPath = path.join(os.tmpdir(), `voxgemini-in-${id}.${isRiffWav ? "wav" : "pcm"}`);
    const mp3Path = path.join(os.tmpdir(), `voxgemini-out-${id}.mp3`);

    try {
      await fs.promises.writeFile(inputPath, rawAudio);
      const ffmpegArgs = isRiffWav
        ? ["-y", "-loglevel", "error", "-i", inputPath]
        : [
            "-y",
            "-loglevel",
            "error",
            "-f",
            "s16le",
            "-ar",
            String(sampleRate),
            "-ac",
            "1",
            "-i",
            inputPath,
          ];
      await execFileAsync("ffmpeg", [
        ...ffmpegArgs,
        "-vn",
        "-codec:a",
        "libmp3lame",
        "-b:a",
        bitrate,
        "-ar",
        "44100",
        mp3Path,
      ]);
      return await fs.promises.readFile(mp3Path);
    } finally {
      await fs.promises.unlink(inputPath).catch(() => {});
      await fs.promises.unlink(mp3Path).catch(() => {});
    }
  }

  async function synthesizeGeminiTts(params: {
    text: string;
    voiceName?: string;
    ttsModel?: string;
    lockedModel?: string;
    languageLock?: unknown;
    voicePersonaStyle?: string;
    expressionOverrideEnabled?: boolean;
    stylePrompt?: string;
    emotion?: string;
    speed?: number;
    beatRole?: string;
    isEnglishQuote?: boolean;
    strictVoiceLock?: boolean;
    totalChunks?: number;
  }) {
    const trimmedText = params.text.trim();
    const safeVoice = VALID_VOICES.has(String(params.voiceName))
      ? String(params.voiceName)
      : "Fenrir";
    const safeSpeed = Math.min(1.3, Math.max(0.8, Number(params.speed) || 1.0));
    const paceText = buildPaceDescriptor(safeSpeed);
    const effectiveLang = detectScriptLanguage(trimmedText, params.languageLock);
    const safePersonaStyle =
      typeof params.voicePersonaStyle === "string" ? params.voicePersonaStyle.trim() : "";
    const allowOverride = Boolean(params.expressionOverrideEnabled);
    const safeEmotion =
      allowOverride && typeof params.emotion === "string" && params.emotion.trim()
        ? params.emotion.trim()
        : "Natural";
    const safeCustomStyle =
      allowOverride && typeof params.stylePrompt === "string" ? params.stylePrompt.trim() : "";
    const strictLock = Boolean(params.strictVoiceLock);
    const totalChunks = Math.max(1, Number(params.totalChunks) || 1);
    const beatCue = strictLock ? null : buildBeatDirectionCue(params.beatRole);
    const effectiveBeatSpeed = beatCue
      ? Math.min(1.3, Math.max(0.8, safeSpeed + getBeatSpeedDelta(params.beatRole)))
      : safeSpeed;
    const effectivePaceText = buildPaceDescriptor(effectiveBeatSpeed);

    // Only enforce strict pitch lock when beat shifts are NOT active
    const acousticAnchor =
      !beatCue && (strictLock || totalChunks > 1)
        ? "VOICE TIMBRE LOCK: Maintain the exact same single speaker vocal pitch, baritone/tone register, chest weight, and pronunciation from start to end—never drift pitch, age, accent, or gender across parts"
        : null;

    const combinedPromptText = `${safePersonaStyle} ${safeCustomStyle}`;
    const isColloquialBanglaStyle =
      /(?:colloquial|regional|dialect|bangladeshi|আঞ্চলিক|চলিত|আছিলো|কইরা|আমাগো|পোলাপান)/i.test(
        combinedPromptText
      );

    const languageLockCue =
      effectiveLang === "bn_bilingual"
        ? !strictLock && params.isEnglishQuote
          ? "Speak primarily in pure standard Bengali with authentic Bengali phonetics, and pronounce embedded English phrases clearly in natural English"
          : "Speak primarily in pure standard Bengali (Bangla) with authentic Bengali phonetics, pronouncing any embedded English words smoothly"
        : effectiveLang === "bn"
          ? isColloquialBanglaStyle
            ? "Speak strictly in natural Bangladeshi regional colloquial Bengali (Bangla) exactly as written—preserve dialect words like আছিলো, কইরা, আমাগো, পোলাপান, যাইতাম faithfully without altering them into formal standard Bengali"
            : "Speak strictly in pure, authentic standard Bengali (Bangla) with natural Bengali phonetics"
          : "Speak strictly in clear, natural English";

    // When a beat cue is active, let the beat direction lead delivery instead of suppressing it
    // with "steady / uniform tone" persona or custom instructions.
    const includePersonaStyle =
      !beatCue && Boolean(safePersonaStyle) && (!allowOverride || !safeCustomStyle);
    const beatColloquialAnchor =
      beatCue && isColloquialBanglaStyle
        ? "Warm 28-32yo Bangladeshi male storyteller voice with natural breaths, raw conversational intimacy, and distinct character acting on dialogue"
        : null;

    const styleSegments = beatCue
      ? [
          languageLockCue,
          beatColloquialAnchor,
          beatCue,
          safeEmotion !== "Natural" ? `${safeEmotion} emotional coloring` : null,
          `${effectivePaceText} pacing`,
        ].filter(Boolean)
      : [
          acousticAnchor,
          languageLockCue,
          includePersonaStyle ? safePersonaStyle : null,
          safeCustomStyle || null,
          safeEmotion !== "Natural" ? `${safeEmotion} emotional tone` : null,
          `${effectivePaceText} pacing`,
        ].filter(Boolean);

    const combinedStyleInstruction = styleSegments.join(". ");

    const clients = getGeminiClients();

    const ttsModels = [
      "gemini-3.8-flash-lite-tts",
      "gemini-3.8-flash-tts",
      "gemini-2.5-flash-preview-tts",
    ];

    const requestedLockedModel =
      typeof params.lockedModel === "string" && ttsModels.includes(params.lockedModel)
        ? params.lockedModel
        : null;
    const requestedTtsModel =
      typeof params.ttsModel === "string" && ttsModels.includes(params.ttsModel)
        ? params.ttsModel
        : null;

    // Strictly lock to the chosen TTS model across all configured API keys so the voice timbre never shifts
    const pinnedModel = requestedLockedModel || requestedTtsModel || ttsModels[0];
    const allPairs: Array<{ slot: number; client: GoogleGenAI; model: string }> = clients.map(
      ({ slot, client }) => ({ slot, client, model: pinnedModel })
    );
    const activePairs = allPairs.filter((p) => !isModelInCooldown(p.slot, p.model));
    const pairsToTry = activePairs.length > 0 ? activePairs : allPairs;

    let response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null = null;
    let usedModel = pairsToTry[0].model;
    let lastErr: unknown = null;
    const attempts: string[] = [];
    const maxAttemptsPerKey = pairsToTry.length === 1 ? 2 : 1;

    const routeStart = Date.now();
    const PER_ATTEMPT_TIMEOUT_MS = 32000;
    const TOTAL_BUDGET_MS = 45000;

    for (const { slot, client, model } of pairsToTry) {
      if (attempts.length > 0 && Date.now() - routeStart >= TOTAL_BUDGET_MS) {
        break;
      }
      const t0 = Date.now();
      const attemptAbort = new AbortController();
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      try {
        usedModel = model;
        const supportsSpeechMetadata = model.startsWith("gemini-3.8");
        const userPart = supportsSpeechMetadata
          ? {
              text: trimmedText,
              speechMetadata: {
                style: combinedStyleInstruction,
              },
            }
          : {
              text:
                effectiveLang === "bn" || effectiveLang === "bn_bilingual"
                  ? trimmedText
                  : allowOverride && safeCustomStyle
                    ? `${safeCustomStyle}: ${trimmedText}`
                    : trimmedText,
            };

        const callPromise = withRetry(
          () =>
            client.models.generateContent({
              model,
              contents: [
                {
                  role: "user",
                  parts: [userPart],
                },
              ],
              config: {
                abortSignal: attemptAbort.signal,
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: safeVoice,
                    },
                  },
                },
              },
            }),
          maxAttemptsPerKey,
          800
        );

        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timeoutHandle = setTimeout(() => {
            attemptAbort.abort();
            const err = new Error(
              `Request timed out after ${Math.round(PER_ATTEMPT_TIMEOUT_MS / 1000)}s`
            ) as Error & { statusCode?: number; code?: string };
            err.statusCode = 504;
            err.code = "UPSTREAM_TIMEOUT";
            reject(err);
          }, PER_ATTEMPT_TIMEOUT_MS);
        });

        response = await Promise.race([callPromise, timeoutPromise]);
        const elapsed = Date.now() - t0;
        pushTtsDiagnostic(`OK k${slot} ${model} ${trimmedText.length}c ${elapsed}ms`);
        console.log(`[TTS OK] k${slot}:${model} (${trimmedText.length} chars) in ${elapsed}ms`);
        break;
      } catch (err) {
        lastErr = err;
        const elapsed = Date.now() - t0;
        const classified = classifyGeminiError(err);
        markModelCooldown(slot, model, classified.status, classified.details);
        attempts.push(`k${slot}:${classified.status}:${classified.code}`);
        pushTtsDiagnostic(
          `FAIL k${slot} ${model} ${trimmedText.length}c ${classified.status}:${classified.code} ${elapsed}ms`
        );
        console.warn(
          `[TTS FAIL] k${slot}:${model} (${trimmedText.length} chars) -> ${classified.status} ${classified.code} in ${elapsed}ms`
        );
        if (![400, 403, 404, 408, 429, 500, 502, 503, 504].includes(classified.status)) {
          throw err;
        }
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      }
    }

    if (!response) {
      const errToThrow =
        lastErr instanceof Error
          ? lastErr
          : new Error("All Gemini API keys and TTS models are currently unavailable.");
      (errToThrow as Error & { attempts?: string[] }).attempts = attempts;
      throw errToThrow;
    }

    const part = response.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData && p.inlineData.data
    );

    if (!part?.inlineData?.data) {
      const emptyErr = new Error(
        "Gemini did not return audio data for this chunk. Try simplifying special symbols or adjusting the style prompt."
      ) as Error & { statusCode?: number; code?: string };
      emptyErr.statusCode = 502;
      emptyErr.code = "EMPTY_AUDIO";
      throw emptyErr;
    }

    const mimeType = part.inlineData.mimeType || "audio/L16;codec=pcm;rate=24000";
    const decodedHead = Buffer.from(part.inlineData.data.slice(0, 64), "base64");
    const sampleRate = parseSampleRate(mimeType, decodedHead);

    return {
      audioBase64: part.inlineData.data,
      mimeType,
      sampleRate,
      voiceName: safeVoice,
      model: usedModel,
      detectedLanguage: effectiveLang,
    };
  }

  // 1. Native Gemini Text-to-Speech with Model Pinning, Language Lock & speechMetadata
  app.post("/api/tts", async (req, res) => {
    try {
      const {
        text,
        voiceName = "Fenrir",
        ttsModel = "gemini-3.8-flash-lite-tts",
        lockedModel = "",
        languageLock = "auto",
        voicePersonaStyle = "",
        expressionOverrideEnabled = false,
        stylePrompt = "",
        emotion = "Natural",
        speed = 1.0,
        beatRole = "",
        isEnglishQuote = false,
        strictVoiceLock = false,
        totalChunks = 1,
      } = req.body ?? {};

      if (typeof text !== "string" || !text.trim()) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Script text is required for speech synthesis.",
        });
        return;
      }

      if (text.trim().length > 4500) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Single chunk exceeds maximum length. Split long scripts into chunks first.",
        });
        return;
      }

      const result = await synthesizeGeminiTts({
        text,
        voiceName,
        ttsModel,
        lockedModel,
        languageLock,
        voicePersonaStyle,
        expressionOverrideEnabled,
        stylePrompt,
        emotion,
        speed,
        beatRole,
        isEnglishQuote: Boolean(isEnglishQuote),
        strictVoiceLock: Boolean(strictVoiceLock),
        totalChunks: Number(totalChunks) || 1,
      });

      res.json(result);
    } catch (err) {
      const parsed = classifyGeminiError(err);
      const attempts =
        typeof err === "object" && err !== null && "attempts" in err
          ? (err as { attempts?: string[] }).attempts
          : undefined;
      console.warn(
        `[TTS Route ${parsed.status}] ${parsed.code}: ${parsed.message}`,
        attempts ? attempts.join(", ") : ""
      );
      res.status(parsed.status).json(attempts ? { ...parsed, attempts } : parsed);
    }
  });

  // 1a. List saved voice preview IDs on server disk
  app.get("/api/voice-previews", async (_req, res) => {
    const ids = new Set<string>();
    for (const dir of [PUBLIC_PREVIEW_DIR, DIST_PREVIEW_DIR]) {
      if (fs.existsSync(dir)) {
        const files = await fs.promises.readdir(dir).catch(() => []);
        for (const f of files) {
          if (f.endsWith(".mp3")) ids.add(f.slice(0, -4));
        }
      }
    }
    res.json({ cachedIds: Array.from(ids) });
  });

  // 1b. Permanent Generate-Once Voice Preview Endpoint (serves disk MP3 or synthesizes once and saves to disk)
  app.post("/api/voice-preview", async (req, res) => {
    try {
      const {
        voiceId = "",
        text = "",
        voiceName = "Fenrir",
        languageLock = "auto",
        voicePersonaStyle = "",
        speed = 1.0,
      } = req.body ?? {};

      const safeId = String(voiceId)
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "")
        .slice(0, 64);

      if (!safeId) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Voice ID is required for preview playback.",
        });
        return;
      }

      // Check permanent disk cache first (zero API calls)
      const existingPath = findSavedPreviewPath(safeId);
      if (existingPath) {
        const savedMp3 = await fs.promises.readFile(existingPath);
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", String(savedMp3.byteLength));
        res.setHeader("X-Preview-Source", "disk-cache");
        res.send(savedMp3);
        return;
      }

      if (typeof text !== "string" || !text.trim()) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Preview text is required on first generation.",
        });
        return;
      }

      const ttsResult = await synthesizeGeminiTts({
        text: text.trim().slice(0, 600),
        voiceName,
        languageLock,
        voicePersonaStyle,
        expressionOverrideEnabled: false,
        speed,
      });

      const rawAudio = Buffer.from(ttsResult.audioBase64, "base64");
      const mp3Buffer = await encodeAudioToMp3Buffer(rawAudio, ttsResult.sampleRate, "128k");

      // Persist permanently on server disk for built-in/named voices so it never needs regeneration
      if (!safeId.startsWith("custom-")) {
        await fs.promises.mkdir(PUBLIC_PREVIEW_DIR, { recursive: true });
        await fs.promises.writeFile(path.join(PUBLIC_PREVIEW_DIR, `${safeId}.mp3`), mp3Buffer);
        if (fs.existsSync(path.resolve(__dirname, "dist"))) {
          await fs.promises.mkdir(DIST_PREVIEW_DIR, { recursive: true });
          await fs.promises
            .writeFile(path.join(DIST_PREVIEW_DIR, `${safeId}.mp3`), mp3Buffer)
            .catch(() => {});
        }
      }

      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", String(mp3Buffer.byteLength));
      res.setHeader("X-Preview-Source", "generated-saved");
      res.send(mp3Buffer);
    } catch (err) {
      const parsed = classifyGeminiError(err);
      console.warn(`[Voice Preview ${parsed.status}] ${parsed.code}: ${parsed.message}`);
      res.status(parsed.status).json(parsed);
    }
  });

  // Temporary prepared audio downloads (5 min TTL) so iframe/mobile browsers can download via HTTP Content-Disposition
  const preparedDownloads = new Map<
    string,
    { filePath: string; mimeType: string; filename: string; expiresAt: number }
  >();
  const uploadChunks = new Map<string, { chunks: Buffer[]; totalBytes: number; expiresAt: number }>();

  function sweepExpiredTempAudio(): void {
    const now = Date.now();
    for (const [token, entry] of preparedDownloads.entries()) {
      if (entry.expiresAt <= now) {
        preparedDownloads.delete(token);
        fs.promises.unlink(entry.filePath).catch(() => {});
      }
    }
    for (const [uploadId, entry] of uploadChunks.entries()) {
      if (entry.expiresAt <= now) {
        uploadChunks.delete(uploadId);
      }
    }
  }

  async function savePreparedDownload(
    buffer: Buffer,
    mimeType: string,
    ext: "mp3" | "wav",
    filename: string
  ): Promise<string> {
    sweepExpiredTempAudio();
    const token = crypto.randomUUID();
    const safeFile = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
    const filePath = path.join(os.tmpdir(), `voxgemini-dl-${token}.${ext}`);
    await fs.promises.writeFile(filePath, buffer);
    preparedDownloads.set(token, {
      filePath,
      mimeType,
      filename: safeFile,
      expiresAt: Date.now() + 8 * 60 * 1000,
    });
    return token;
  }

  // 1c. WAV -> MP3 Studio Export via ffmpeg (supports direct POST + X-Download-Token)
  app.post(
    "/api/convert-mp3",
    express.raw({
      type: ["audio/wav", "audio/wave", "audio/x-wav", "application/octet-stream"],
      limit: "45mb",
    }),
    async (req, res) => {
      const rawWav = req.body;
      if (!Buffer.isBuffer(rawWav) || rawWav.byteLength < 44) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Valid WAV audio bytes are required for MP3 export.",
        });
        return;
      }

      try {
        const requestedName =
          typeof req.query.filename === "string" && req.query.filename.trim()
            ? req.query.filename.trim()
            : "voiceover.mp3";
        const mp3Buffer = await encodeAudioToMp3Buffer(rawWav, 24000, "192k");
        const token = await savePreparedDownload(mp3Buffer, "audio/mpeg", "mp3", requestedName);
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", String(mp3Buffer.byteLength));
        res.setHeader("X-Download-Token", token);
        res.setHeader("Content-Disposition", `attachment; filename="${requestedName.replace(/[^a-zA-Z0-9._-]/g, "-")}"`);
        res.send(mp3Buffer);
      } catch (err) {
        console.warn("[MP3 Convert Error]", err);
        res.status(500).json({
          code: "MP3_CONVERSION_FAILED",
          message: "Failed to encode MP3 file on server. You can still download the WAV file.",
        });
      }
    }
  );

  // 1d. Chunked WAV Upload -> MP3 Export (prevents proxy 413 Payload Too Large on 3–10+ minute audio)
  app.post(
    "/api/convert-mp3-chunk",
    express.raw({
      type: ["application/octet-stream", "audio/wav", "audio/wave", "audio/x-wav"],
      limit: "4mb",
    }),
    (req, res) => {
      sweepExpiredTempAudio();
      const uploadId = String(req.headers["x-upload-id"] || "").trim();
      const chunkIndex = Number(req.headers["x-chunk-index"]);
      const totalChunks = Number(req.headers["x-total-chunks"]);
      const chunkBuf = req.body;

      if (
        !/^[a-zA-Z0-9_-]{8,64}$/.test(uploadId) ||
        !Number.isInteger(chunkIndex) ||
        chunkIndex < 0 ||
        !Number.isInteger(totalChunks) ||
        totalChunks < 1 ||
        totalChunks > 60 ||
        chunkIndex >= totalChunks ||
        !Buffer.isBuffer(chunkBuf) ||
        chunkBuf.byteLength === 0
      ) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Invalid MP3 upload chunk parameters.",
        });
        return;
      }

      let session = uploadChunks.get(uploadId);
      if (!session) {
        session = {
          chunks: new Array<Buffer>(totalChunks),
          totalBytes: 0,
          expiresAt: Date.now() + 5 * 60 * 1000,
        };
        uploadChunks.set(uploadId, session);
      }
      if (session.chunks.length !== totalChunks) {
        res.status(400).json({ code: "BAD_REQUEST", message: "Mismatched total chunk count." });
        return;
      }
      if (!session.chunks[chunkIndex]) {
        session.totalBytes += chunkBuf.byteLength;
      }
      if (session.totalBytes > 60 * 1024 * 1024) {
        uploadChunks.delete(uploadId);
        res.status(413).json({ code: "PAYLOAD_TOO_LARGE", message: "Audio exceeds 60MB limit." });
        return;
      }
      session.chunks[chunkIndex] = Buffer.from(chunkBuf);
      session.expiresAt = Date.now() + 5 * 60 * 1000;
      res.json({ ok: true, received: chunkIndex + 1, totalChunks });
    }
  );

  app.post("/api/convert-mp3-finish", async (req, res) => {
    const { uploadId, filename = "voiceover.mp3" } = req.body ?? {};
    if (typeof uploadId !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(uploadId)) {
      res.status(400).json({ code: "BAD_REQUEST", message: "Invalid uploadId." });
      return;
    }

    const session = uploadChunks.get(uploadId);
    uploadChunks.delete(uploadId);
    if (!session || session.chunks.some((c) => !Buffer.isBuffer(c))) {
      res.status(400).json({
        code: "INCOMPLETE_UPLOAD",
        message: "Some audio upload chunks were missing. Please try MP3 export again.",
      });
      return;
    }

    try {
      const fullWav = Buffer.concat(session.chunks);
      const mp3Buffer = await encodeAudioToMp3Buffer(fullWav, 24000, "192k");
      const safeName =
        typeof filename === "string" && filename.trim() ? filename.trim() : "voiceover.mp3";
      const token = await savePreparedDownload(mp3Buffer, "audio/mpeg", "mp3", safeName);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", String(mp3Buffer.byteLength));
      res.setHeader("X-Download-Token", token);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeName.replace(/[^a-zA-Z0-9._-]/g, "-")}"`
      );
      res.send(mp3Buffer);
    } catch (err) {
      console.warn("[Chunked MP3 Convert Error]", err);
      res.status(500).json({
        code: "MP3_CONVERSION_FAILED",
        message: "Failed to encode MP3 file on server. You can still download the WAV file.",
      });
    }
  });

  // 1e. Direct HTTP attachment download endpoint (works even when blob: downloads are blocked in iframes/mobile)
  app.get("/api/download-file/:token", async (req, res) => {
    const token = String(req.params.token || "").trim();
    if (!/^[a-f0-9-]{16,64}$/i.test(token)) {
      res.status(404).type("text/plain").send("Download link expired or invalid.");
      return;
    }
    const entry = preparedDownloads.get(token);
    if (!entry || entry.expiresAt <= Date.now() || !fs.existsSync(entry.filePath)) {
      if (entry) preparedDownloads.delete(token);
      res.status(404).type("text/plain").send("Download link expired. Please click MP3 again.");
      return;
    }
    const requestedName =
      typeof req.query.name === "string" && req.query.name.trim()
        ? req.query.name.trim().replace(/[^a-zA-Z0-9._-]/g, "-")
        : entry.filename;

    res.setHeader("Content-Type", entry.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${requestedName}"`);
    res.sendFile(entry.filePath);
  });

  // 2. Speech-to-Voice: Transcribe audio & detect emotion/pacing
  app.post("/api/transcribe", async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body ?? {};

      if (typeof audioBase64 !== "string" || !audioBase64.trim()) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Audio data is required for transcription.",
        });
        return;
      }

      const safeMime =
        typeof mimeType === "string" && mimeType.startsWith("audio/")
          ? mimeType.split(";")[0]
          : "audio/webm";

      const clients = getGeminiClients();

      const analysisModels = [
        "gemini-3.1-flash-lite",
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
      ];
      let response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null = null;
      let lastErr: unknown = null;
      const attempts: string[] = [];

      outerTranscribe: for (const { slot, client } of clients) {
        for (const candidateModel of analysisModels) {
          if (isModelInCooldown(slot, candidateModel)) continue;
          try {
            response = await withRetry(() =>
              client.models.generateContent({
                model: candidateModel,
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        inlineData: {
                          mimeType: safeMime,
                          data: audioBase64,
                        },
                      },
                      {
                        text: [
                          "Listen carefully to this audio clip (which may be in Bengali/Bangla, English, or a mix of both).",
                          "1. Transcribe every spoken word accurately in its original script (Bengali Unicode script for Bengali, English alphabet for English) with clean punctuation suitable for a YouTube voiceover script.",
                          "2. Detect the speaker's emotional tone, energy, and pacing.",
                          "3. Recommend the single best matching voice from this exact list: Charon, Fenrir, Orus, Kore, Puck, Aoede, Zephyr, Leda.",
                          "4. Write a concise director style prompt (max 20 words) that recreates this delivery in TTS.",
                          "5. Estimate the ideal pacing speed multiplier between 0.85 and 1.25.",
                        ].join("\n"),
                      },
                    ],
                  },
                ],
                config: {
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      transcript: {
                        type: Type.STRING,
                        description: "Clean verbatim transcription in the original language and script.",
                      },
                      language: {
                        type: Type.STRING,
                        description: "Detected spoken language, e.g. Bengali, English, or Bilingual (Bengali & English).",
                      },
                      detectedEmotion: {
                        type: Type.STRING,
                        description: "Short label for emotional tone, e.g. Suspenseful & Dramatic, Warm & Calm, Energetic Explainer.",
                      },
                      detectedPacing: {
                        type: Type.STRING,
                        description: "Short description of cadence and rhythm, e.g. Measured with dramatic pauses.",
                      },
                      suggestedStylePrompt: {
                        type: Type.STRING,
                        description: "Concise director style instruction to reproduce this delivery.",
                      },
                      recommendedVoice: {
                        type: Type.STRING,
                        description: "One of: Charon, Fenrir, Orus, Kore, Puck, Aoede, Zephyr, Leda.",
                      },
                      recommendedSpeed: {
                        type: Type.NUMBER,
                        description: "Numeric speed multiplier between 0.85 and 1.25.",
                      },
                    },
                    required: [
                      "transcript",
                      "language",
                      "detectedEmotion",
                      "detectedPacing",
                      "suggestedStylePrompt",
                      "recommendedVoice",
                      "recommendedSpeed",
                    ],
                  },
                },
              })
            );
            break outerTranscribe;
          } catch (err) {
            lastErr = err;
            const classified = classifyGeminiError(err);
            markModelCooldown(slot, candidateModel, classified.status, classified.details);
            attempts.push(`k${slot}:${candidateModel}:${classified.status}`);
            if (![400, 403, 404, 429, 500, 503].includes(classified.status)) {
              throw err;
            }
          }
        }
      }

      if (response) {
        const rawJson = (response.text || "").trim();
        if (!rawJson) {
          res.status(502).json({
            code: "EMPTY_RESPONSE",
            message: "Gemini returned an empty transcription. Ensure the clip contains audible speech.",
          });
          return;
        }
        const data = JSON.parse(rawJson);
        if (!VALID_VOICES.has(data.recommendedVoice)) {
          data.recommendedVoice = "Fenrir";
        }
        data.recommendedSpeed = Math.min(1.3, Math.max(0.8, Number(data.recommendedSpeed) || 1.0));
        res.json(data);
        return;
      }

      // Dedicated fallback using gemini-3.5-transcribe (plain text, no JSON mode)
      try {
        let transcribeResp: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null = null;
        let transcribeErr: unknown = null;
        for (const { client } of clients) {
          try {
            transcribeResp = await withRetry(() =>
              client.models.generateContent({
                model: "gemini-3.5-transcribe",
                contents: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: safeMime,
                        data: audioBase64,
                      },
                    },
                    {
                      text: "Transcribe this audio accurately in its original language (Bengali Unicode script or English) with natural punctuation.",
                    },
                  ],
                },
              })
            );
            break;
          } catch (err) {
            transcribeErr = err;
          }
        }
        if (!transcribeResp) {
          throw transcribeErr || new Error("Transcription failed.");
        }

        const transcript = (transcribeResp.text || "").trim();
        if (!transcript) {
          res.status(502).json({
            code: "EMPTY_RESPONSE",
            message: "Gemini returned an empty transcription. Ensure the clip contains audible speech.",
          });
          return;
        }

        const hasBengali = /[\u0980-\u09FF]/.test(transcript);
        const hasLatin = /[a-zA-Z]/.test(transcript);
        const language =
          hasBengali && hasLatin
            ? "Bilingual (Bengali & English)"
            : hasBengali
              ? "Bengali"
              : "English";

        res.json({
          transcript,
          language,
          detectedEmotion: "Natural & Clear",
          detectedPacing: "Steady conversational cadence",
          suggestedStylePrompt: hasBengali
            ? "Clear, expressive standard Bengali YouTube narrator with balanced pacing"
            : "Clear, engaging YouTube narrator with steady studio pacing",
          recommendedVoice: hasBengali ? "Aoede" : "Fenrir",
          recommendedSpeed: 1.0,
        });
        return;
      } catch (fallbackErr) {
        const classified = classifyGeminiError(fallbackErr);
        attempts.push(`gemini-3.5-transcribe:${classified.status}`);
        const parsed = classifyGeminiError(lastErr || fallbackErr);
        res.status(parsed.status).json({ ...parsed, attempts });
      }
    } catch (err) {
      const parsed = classifyGeminiError(err);
      res.status(parsed.status).json(parsed);
    }
  });

  function extractYouTubeVideoId(rawUrl: string): string | null {
    try {
      const parsed = new URL(rawUrl.trim());
      const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        const id = parsed.pathname.split("/").filter(Boolean)[0] || "";
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
      if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
        const vParam = parsed.searchParams.get("v") || "";
        if (/^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
        const parts = parsed.pathname.split("/").filter(Boolean);
        if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1]) {
          return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  // 3. Voice Style Matcher: Reference voice acoustic analysis (Uploaded Audio OR YouTube Video Link)
  app.post("/api/style-match", async (req, res) => {
    try {
      const { audioBase64, mimeType, youtubeUrl } = req.body ?? {};

      const hasAudio = typeof audioBase64 === "string" && audioBase64.trim().length > 0;
      const rawYt = typeof youtubeUrl === "string" ? youtubeUrl.trim() : "";
      const ytId = rawYt ? extractYouTubeVideoId(rawYt) : null;

      if (!hasAudio && !rawYt) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Please upload a 10–30 second reference audio clip or paste a valid YouTube video link.",
        });
        return;
      }

      if (rawYt && !ytId) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Invalid YouTube link. Paste a standard youtube.com/watch?v=... or youtu.be/... video URL.",
        });
        return;
      }

      const safeMime =
        typeof mimeType === "string" && mimeType.startsWith("audio/")
          ? mimeType.split(";")[0]
          : "audio/mpeg";

      const mediaPart = ytId
        ? {
            fileData: {
              fileUri: `https://www.youtube.com/watch?v=${ytId}`,
            },
          }
        : {
            inlineData: {
              mimeType: safeMime,
              data: audioBase64,
            },
          };

      const clients = getGeminiClients();

      const analysisModels = [
        "gemini-3.1-flash-lite",
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
      ];
      let response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null = null;
      let lastErr: unknown = null;
      const attempts: string[] = [];

      outerStyleMatch: for (const { slot, client } of clients) {
        for (const candidateModel of analysisModels) {
          if (isModelInCooldown(slot, candidateModel)) continue;
          try {
            response = await withRetry(() =>
              client.models.generateContent({
                model: candidateModel,
                contents: [
                  {
                    role: "user",
                    parts: [
                      mediaPart,
                      {
                        text: [
                          "You are an expert broadcast voice director and acoustic engineer.",
                          ytId
                            ? "Listen carefully to the PRIMARY narrator/storyteller voice in this YouTube video (focus on vocal timbre, gender, age, pitch register, cadence, energy, articulation, pause habits, and storytelling archetype; ignore background music)."
                            : "Analyze this reference voice clip (10–30 seconds) for gender, pitch register, cadence, energy, articulation, pause habits, and overall narrative archetype.",
                          "Then map this speaker to the closest preset voice from this exact catalog (STRICTLY match the speaker's gender—choose Male presets for male voices and Female presets for female voices):",
                          "- Fenrir (Male): Deep resonant authoritative baritone (documentaries, deep facts)",
                          "- Charon (Male): Calm, warm, conversational smooth mid-low narrator (storytelling, video essays, science explainers)",
                          "- Orus (Male): Grave intense low-register suspenseful storyteller (thrillers, mystery)",
                          "- Puck (Male): Energetic youthful dynamic conversational host (YouTube Shorts, tech)",
                          "- Aoede (Female): Warm cinematic expressive storyteller (audiobooks, emotional narratives)",
                          "- Kore (Female): Crisp articulate friendly host (tutorials, infotainment)",
                          "- Zephyr (Female): Bright breezy upbeat presenter (vlogs, fast explainers)",
                          "- Leda (Female): Sophisticated gentle calm narrator (history, nature docs)",
                          "Craft a crisp, actionable director style prompt so Gemini TTS mirrors this speaker's delivery cadence, emotional tone, and rhythm as closely as possible.",
                        ].join("\n"),
                      },
                    ],
                  },
                ],
                config: {
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      recommendedVoice: {
                        type: Type.STRING,
                        description: "Exact preset voice name from the 8-voice catalog.",
                      },
                      matchConfidenceSummary: {
                        type: Type.STRING,
                        description: "One-sentence explanation of why this preset matches the reference speaker.",
                      },
                      pitchProfile: {
                        type: Type.STRING,
                        description: "Observed pitch and vocal weight, e.g. Low-mid warm baritone.",
                      },
                      cadenceProfile: {
                        type: Type.STRING,
                        description: "Observed pacing, rhythm, and pause habits.",
                      },
                      energyLevel: {
                        type: Type.STRING,
                        description: "Vocal energy level, e.g. Controlled & poised, High-energy Punchy.",
                      },
                      narrativeStyle: {
                        type: Type.STRING,
                        description: "Detected genre/style archetype, e.g. Investigative YouTube Documentary.",
                      },
                      generatedStylePrompt: {
                        type: Type.STRING,
                        description: "Tailored 12-25 word style instruction prompt ready for Gemini TTS.",
                      },
                      recommendedEmotion: {
                        type: Type.STRING,
                        description: "One of: Natural, Dramatic, Warm, Energetic, Suspenseful, Conversational.",
                      },
                      recommendedSpeed: {
                        type: Type.NUMBER,
                        description: "Suggested pacing multiplier between 0.8 and 1.3.",
                      },
                      recommendedPauseMs: {
                        type: Type.INTEGER,
                        description: "Suggested pause duration in milliseconds: 400, 700, or 1200.",
                      },
                    },
                    required: [
                      "recommendedVoice",
                      "matchConfidenceSummary",
                      "pitchProfile",
                      "cadenceProfile",
                      "energyLevel",
                      "narrativeStyle",
                      "generatedStylePrompt",
                      "recommendedEmotion",
                      "recommendedSpeed",
                      "recommendedPauseMs",
                    ],
                  },
                },
              })
            );
            break outerStyleMatch;
          } catch (err) {
            lastErr = err;
            const classified = classifyGeminiError(err);
            markModelCooldown(slot, candidateModel, classified.status, classified.details);
            attempts.push(`k${slot}:${candidateModel}:${classified.status}`);
            if (![400, 403, 404, 429, 500, 503].includes(classified.status)) {
              throw err;
            }
          }
        }
      }

      if (!response) {
        const parsed = classifyGeminiError(lastErr || new Error("Voice style analysis failed."));
        res.status(parsed.status).json({ ...parsed, attempts });
        return;
      }

      const rawJson = (response.text || "").trim();
      if (!rawJson) {
        res.status(502).json({
          code: "EMPTY_RESPONSE",
          message: "Gemini returned an empty voice analysis. Try a clearer 10–30 second speech sample.",
        });
        return;
      }

      const data = JSON.parse(rawJson);
      if (!VALID_VOICES.has(data.recommendedVoice)) {
        data.recommendedVoice = "Charon";
      }
      data.recommendedSpeed = Math.min(1.3, Math.max(0.8, Number(data.recommendedSpeed) || 1.0));
      data.recommendedPauseMs = [400, 700, 1200].includes(Number(data.recommendedPauseMs))
        ? Number(data.recommendedPauseMs)
        : 700;

      res.json(data);
    } catch (err) {
      const parsed = classifyGeminiError(err);
      res.status(parsed.status).json(parsed);
    }
  });

  // 4. Whole-Story Tone, Pacing & Voice Advisor (gemini-4-hydrogen)
  app.post("/api/analyze-script-tone", async (req, res) => {
    try {
      const { script, currentFormat = "shorts" } = req.body ?? {};

      if (typeof script !== "string" || script.trim().length < 20) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Please enter at least a short paragraph before running AI story analysis.",
        });
        return;
      }

      const trimmedScript = script.trim().slice(0, 14000);
      const clients = getGeminiClients();
      const analysisModels = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];

      let response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null = null;
      let lastErr: unknown = null;
      const attempts: string[] = [];

      outerToneCheck: for (const { slot, client } of clients) {
        for (const candidateModel of analysisModels) {
          if (isModelInCooldown(slot, candidateModel)) continue;
          try {
            response = await withRetry(() =>
              client.models.generateContent({
                model: candidateModel,
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: [
                          "Read this ENTIRE YouTube voiceover story/script carefully from beginning to ending.",
                          "Analyze the full narrative arc (opening hook, middle body/twists, climax, and ending), language mix (pure Bengali, Bengali + English terms/quotes, or English), emotional undertone, and spoken duration.",
                          "Recommend the best studio settings from our exact catalog:",
                          "- Voices: Fenrir (বাংলা তথ্যচিত্র deep authoritative documentary), subhajit (warm resonant Bengali storyteller), ashwat (calm pleasant nature/facts narrator), arjun (grave Bengali suspense & mystery), ananya (warm emotive moral female), meghna (crisp Bengali science/facts female), rohan (punchy energetic Shorts host), Charon (calm analytical EN), Orus (grave thriller)",
                          "- Emotions: Natural, Dramatic, Warm, Energetic, Suspenseful, Conversational",
                          "- Speed: 0.85 to 1.15 (0.95 for calm/cinematic docs, 1.00 for mystery/long Shorts, 1.05 for punchy <1m Shorts)",
                          "- PauseMs: 250 (viral fast Shorts), 400 (crisp Shorts), 700 (natural documentary), 1200 (deep suspense)",
                          "- VideoFormat: shorts (if <= 3 mins spoken) or long (if > 3 mins or detailed 16:9 doc; user preference hint: " +
                            String(currentFormat) +
                            ")",
                          "- VideoDuration: under_1m, 1_to_2m, 2_to_3m, or 3_plus_m",
                          "- LanguageLock: bn (pure Bengali), bn_bilingual (Bengali with English words/quotes), en, or auto",
                          "Write storyArcBn and reasonBn in natural, crisp Bengali (বাংলা) specifically referencing what happens in THIS story (not generic text).",
                          "Write stylePrompt in concise English (max 22 words) instructing Gemini TTS how to voice this exact story in ONE consistent speaker tone.",
                          "",
                          "SCRIPT:",
                          trimmedScript,
                        ].join("\n"),
                      },
                    ],
                  },
                ],
                config: {
                  ...(candidateModel === "gemini-4-hydrogen"
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      emotion: {
                        type: Type.STRING,
                        description: "One of: Natural, Dramatic, Warm, Energetic, Suspenseful, Conversational",
                      },
                      recommendedVoiceId: {
                        type: Type.STRING,
                        description: "One of: Fenrir, subhajit, ashwat, arjun, ananya, meghna, rohan, Charon, Orus",
                      },
                      speed: {
                        type: Type.NUMBER,
                        description: "Recommended speaking speed between 0.85 and 1.15",
                      },
                      pauseMs: {
                        type: Type.INTEGER,
                        description: "One of: 250, 400, 700, 1200",
                      },
                      videoFormat: {
                        type: Type.STRING,
                        description: "shorts or long",
                      },
                      videoDuration: {
                        type: Type.STRING,
                        description: "under_1m, 1_to_2m, 2_to_3m, or 3_plus_m",
                      },
                      languageLock: {
                        type: Type.STRING,
                        description: "bn, bn_bilingual, en, or auto",
                      },
                      stylePrompt: {
                        type: Type.STRING,
                        description: "Concise English TTS direction (12-22 words) keeping one steady voice tone",
                      },
                      storyArcBn: {
                        type: Type.STRING,
                        description: "Short Bengali description of the story's genre and arc (beginning -> middle -> ending)",
                      },
                      reasonBn: {
                        type: Type.STRING,
                        description: "Clear 1-2 sentence Bengali explanation of why this tone, pacing, and voice suit this story",
                      },
                    },
                    required: [
                      "emotion",
                      "recommendedVoiceId",
                      "speed",
                      "pauseMs",
                      "videoFormat",
                      "videoDuration",
                      "languageLock",
                      "stylePrompt",
                      "storyArcBn",
                      "reasonBn",
                    ],
                  },
                },
              })
            );
            break outerToneCheck;
          } catch (err) {
            lastErr = err;
            const classified = classifyGeminiError(err);
            markModelCooldown(slot, candidateModel, classified.status, classified.details);
            attempts.push(`k${slot}:${candidateModel}:${classified.status}`);
            if (![400, 403, 404, 429, 500, 503].includes(classified.status)) {
              throw err;
            }
          }
        }
      }

      if (!response) {
        const parsed = classifyGeminiError(lastErr || new Error("AI story tone analysis failed."));
        res.status(parsed.status).json({ ...parsed, attempts });
        return;
      }

      const rawJson = (response.text || "").trim();
      if (!rawJson) {
        res.status(502).json({
          code: "EMPTY_RESPONSE",
          message: "Gemini returned an empty story analysis.",
        });
        return;
      }

      const parsedData = JSON.parse(rawJson);
      const validEmotions = new Set([
        "Natural",
        "Dramatic",
        "Warm",
        "Energetic",
        "Suspenseful",
        "Conversational",
      ]);
      const validVoiceIds = new Set([
        "Fenrir",
        "subhajit",
        "ashwat",
        "arjun",
        "ananya",
        "meghna",
        "rohan",
        "Charon",
        "Orus",
      ]);
      const validDurations = new Set(["under_1m", "1_to_2m", "2_to_3m", "3_plus_m"]);
      const validLangs = new Set(["bn", "bn_bilingual", "en", "auto"]);

      const safeEmotion = validEmotions.has(parsedData.emotion)
        ? parsedData.emotion
        : "Dramatic";
      const safeVoiceId = validVoiceIds.has(parsedData.recommendedVoiceId)
        ? parsedData.recommendedVoiceId
        : "Fenrir";
      const safeSpeed = Math.round(
        Math.min(1.15, Math.max(0.85, Number(parsedData.speed) || 1.0)) * 20
      ) / 20;
      const rawPause = Number(parsedData.pauseMs);
      const safePauseMs = [250, 400, 700, 1200].includes(rawPause) ? rawPause : 700;
      const safeFormat = parsedData.videoFormat === "shorts" ? "shorts" : "long";
      const safeDuration = validDurations.has(parsedData.videoDuration)
        ? parsedData.videoDuration
        : safeFormat === "shorts"
          ? "1_to_2m"
          : "2_to_3m";
      const safeLang = validLangs.has(parsedData.languageLock)
        ? parsedData.languageLock
        : "bn";

      res.json({
        emotion: safeEmotion,
        recommendedVoiceId: safeVoiceId,
        speed: safeSpeed,
        pauseMs: safePauseMs,
        videoFormat: safeFormat,
        videoDuration: safeDuration,
        languageLock: safeLang,
        stylePrompt:
          typeof parsedData.stylePrompt === "string" && parsedData.stylePrompt.trim()
            ? parsedData.stylePrompt.trim()
            : "Clear authoritative Bengali documentary narrator with steady studio tone",
        storyArcBn:
          typeof parsedData.storyArcBn === "string" ? parsedData.storyArcBn.trim() : "",
        reasonBn:
          typeof parsedData.reasonBn === "string" ? parsedData.reasonBn.trim() : "",
      });
    } catch (err) {
      const parsed = classifyGeminiError(err);
      res.status(parsed.status).json(parsed);
    }
  });

  // 5. AI Whole-Story Smart Beat Tagger (assigns beat roles per sentence index, preserving 100% original text)
  app.post("/api/auto-beat", async (req, res) => {
    try {
      const { script } = req.body ?? {};
      if (typeof script !== "string" || !script.trim()) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Please write or paste a script before running AI Smart Beats.",
        });
        return;
      }

      const clean = script
        .replace(/\[(hook|curiosity|story|dialogue|fact|suspense|twist|whisper|quote|moral)\]/gi, " ")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\n[ \t]+/g, "\n")
        .trim();

      if (clean.length < 20) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: "Please write at least a full sentence before running AI Smart Beats.",
        });
        return;
      }

      const paragraphs = clean
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);

      const quotedRx = /(?:"[^"\n]{4,}"|“[^”\n]{4,}”|‘[^’\n]{4,}’|«[^»\n]{4,}»)[।.!?]*/g;
      const colonSpeechRx =
        /^([\s\S]*?(?:বলল|বললেন|বলে উঠল|বলে উঠলেন|জিজ্ঞাসা করল|জিজ্ঞাসা করলেন|উত্তর দিল|উত্তর দিলেন|ডেকে বলল|চিৎকার করে বলল|ফিসফিস করে বলল|কইল|said|asked|replied|whispered|shouted)\s*:)\s+(.{4,})$/i;

      const units: Array<{ text: string; isDialogue: boolean }> = [];
      for (const para of paragraphs) {
        const sentences = (
          para.match(/[^.!?।\n]+[.!?।]+["”’'»)]*\s*|[^.!?।\n]+$/g) || [para]
        )
          .map((s) => s.trim())
          .filter(Boolean);
        for (const s of sentences) {
          const matches = [...s.matchAll(quotedRx)];
          const splitParts: Array<{ text: string; isDialogue: boolean }> = [];
          if (matches.length > 0) {
            let cursor = 0;
            for (const m of matches) {
              const idx = m.index ?? 0;
              const before = s.slice(cursor, idx).trim();
              if (before) splitParts.push({ text: before, isDialogue: false });
              const q = m[0].trim();
              if (q) splitParts.push({ text: q, isDialogue: true });
              cursor = idx + m[0].length;
            }
            const tail = s.slice(cursor).trim();
            if (tail) splitParts.push({ text: tail, isDialogue: false });
          } else {
            const cm = s.match(colonSpeechRx);
            if (cm) {
              splitParts.push({ text: cm[1].trim(), isDialogue: false });
              splitParts.push({ text: cm[2].trim(), isDialogue: true });
            } else {
              splitParts.push({ text: s, isDialogue: false });
            }
          }

          for (const part of splitParts) {
            const prev = units[units.length - 1];
            if (prev && !prev.isDialogue && !part.isDialogue && part.text.length < 18) {
              prev.text = `${prev.text} ${part.text}`;
            } else {
              units.push(part);
            }
          }
        }
      }

      if (units.length <= 1) {
        const only = units[0];
        res.json({
          taggedScript: `${only?.isDialogue ? "[dialogue]" : "[hook]"} ${clean}`,
          beatCount: 1,
        });
        return;
      }

      const numberedLines = units
        .slice(0, 80)
        .map((u, idx) => `[${idx}]${u.isDialogue ? " (quoted speech)" : ""} ${u.text}`)
        .join("\n");

      const clients = getGeminiClients();
      const beatModels = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];

      let response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null = null;
      let lastErr: unknown = null;
      const attempts: string[] = [];

      outerAutoBeat: for (const { slot, client } of clients) {
        for (const candidateModel of beatModels) {
          if (isModelInCooldown(slot, candidateModel)) continue;
          try {
            response = await withRetry(() =>
              client.models.generateContent({
                model: candidateModel,
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: [
                          "Read this ENTIRE Bengali/English YouTube script unit by unit and assign the most effective narrative voiceover beat role to every index.",
                          "Available beat roles ONLY:",
                          "- hook: opening attention grabber (sentence 0 or strong opener)",
                          "- curiosity: wonder/question from the narrator that makes viewers curious why or how",
                          "- story: calm, steady storytelling narration and scene building (including narrator attribution like 'একজন লোক এসে বলল,')",
                          "- dialogue: character spoken dialogue inside quotation marks (অন্যের মুখের কথা / সংলাপ যেমন \"এই তুই এভাবে বলছিস কেন?\")",
                          "- fact: crisp scientific explanation, numbers, biological mechanisms, or historical facts",
                          "- suspense: rising danger, mystery, fear, predation, or tension",
                          "- twist: sudden surprising turn, contradiction, or mind-blowing reveal",
                          "- whisper: hushed, eerie, quiet, or secret close-up moment (use sparingly only when quiet tension fits)",
                          "- quote: authoritative book quote or English phrase",
                          "- moral: closing reflection, lesson, or subscribe/comment CTA near the end",
                          "",
                          "Rules:",
                          "- Always assign 'dialogue' to lines marked (quoted speech) unless it is an English book quote ('quote').",
                          "- Never assign 'hook' to a short narrator attribution like 'একজন লোক এসে বলল,' right before dialogue—use 'story' for that.",
                          "- Return one role for every index 0 through " + (Math.min(units.length, 80) - 1) + ".",
                          "- Create a smooth, natural pacing arc across the story.",
                          "",
                          "NUMBERED UNITS:",
                          numberedLines,
                        ].join("\n"),
                      },
                    ],
                  },
                ],
                config: {
                  ...(candidateModel === "gemini-4-hydrogen"
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      beats: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            index: { type: Type.INTEGER },
                            role: { type: Type.STRING },
                          },
                          required: ["index", "role"],
                        },
                      },
                    },
                    required: ["beats"],
                  },
                },
              })
            );
            break outerAutoBeat;
          } catch (err) {
            lastErr = err;
            const classified = classifyGeminiError(err);
            markModelCooldown(slot, candidateModel, classified.status, classified.details);
            attempts.push(`k${slot}:${candidateModel}:${classified.status}`);
            if (![400, 403, 404, 429, 500, 503].includes(classified.status)) {
              throw err;
            }
          }
        }
      }

      if (!response) {
        const parsed = classifyGeminiError(lastErr || new Error("AI Smart Beats analysis failed."));
        res.status(parsed.status).json({ ...parsed, attempts });
        return;
      }

      const rawJson = (response.text || "").trim();
      const parsedJson = rawJson ? JSON.parse(rawJson) : {};
      const validRoles = new Set([
        "hook",
        "curiosity",
        "story",
        "dialogue",
        "fact",
        "suspense",
        "twist",
        "whisper",
        "quote",
        "moral",
      ]);

      const assignedRoles = new Map<number, string>();
      if (Array.isArray(parsedJson?.beats)) {
        for (const item of parsedJson.beats) {
          const idx = Number(item?.index);
          const role = String(item?.role || "").toLowerCase();
          if (Number.isInteger(idx) && validRoles.has(role)) {
            assignedRoles.set(idx, role);
          }
        }
      }

      const grouped: Array<{ role: string; text: string }> = [];
      units.forEach((unit, idx) => {
        const fallbackRole = unit.isDialogue
          ? "dialogue"
          : idx === 0 && !units[1]?.isDialogue
            ? "hook"
            : idx === units.length - 1
              ? "moral"
              : "story";
        let role = assignedRoles.get(idx) || fallbackRole;
        if (unit.isDialogue && role !== "dialogue" && role !== "quote") {
          role = "dialogue";
        }
        const prev = grouped[grouped.length - 1];
        if (prev && prev.role === role && prev.text.length + 1 + unit.text.length <= 550) {
          prev.text = `${prev.text} ${unit.text}`;
        } else {
          grouped.push({ role, text: unit.text });
        }
      });

      res.json({
        taggedScript: grouped.map((b) => `[${b.role}] ${b.text}`).join("\n\n"),
        beatCount: grouped.length,
      });
    } catch (err) {
      const parsed = classifyGeminiError(err);
      res.status(parsed.status).json(parsed);
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexPath = path.join(distDir, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Build output not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VoxGemini Studio server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
