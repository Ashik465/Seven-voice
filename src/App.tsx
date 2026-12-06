import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, X, Camera } from "lucide-react";
import {
  findVoiceProfile,
  getVideoFormatProfile,
  NICHE_PRESETS,
  STUDIO_VOICES,
  type EmotionOption,
  type LanguageLock,
  type NichePreset,
  type TtsModelId,
  type VideoDurationBucket,
  type VideoFormatType,
} from "./data/voices";
import {
  base64ToUint8Array,
  concatenatePcmBuffers,
  extractRawPcmBytes,
  extractWaveformPeaks,
  extractWavSampleRate,
  masterShortsWavBlob,
  pcmToWavBlob,
  resamplePcm16Mono,
  trimOuterSilenceEdges,
  trimPcmSilenceAndGaps,
} from "./lib/audioEngine";
import {
  autoTagShortsScript,
  BEAT_ROLE_LABEL,
  getChunkCharLimit,
  hasBeatTags,
  parseScriptIntoBeats,
  stripBeatTags,
} from "./lib/shortsBeats";
import { type ScriptToneSuggestion } from "./lib/scriptToneAdvisor";
import {
  clearVoiceovers,
  deleteVoiceover,
  listVoiceovers,
  MAX_HISTORY_ITEMS,
  saveVoiceover,
  type VoiceoverRecord,
} from "./lib/historyDb";
import {
  createCustomVoiceRecord,
  loadCustomVoices,
  persistCustomVoices,
  type SavedCustomVoice,
} from "./lib/customVoices";
import {
  deletePreviewBlob,
  hasPreviewBlob,
  savePreviewBlob,
} from "./lib/previewCacheDb";
import { StudioStage3D, type StageCameraPreset } from "./components/StudioStage3D";
import { TtsStudioTab, type GenerationProgress } from "./components/TtsStudioTab";
import { SpeechToVoiceTab } from "./components/SpeechToVoiceTab";
import { StyleCloneTab, type StyleMatchResult } from "./components/StyleCloneTab";
import { VoiceLibraryDrawer } from "./components/VoiceLibraryDrawer";
import { WaveformDock, type ActiveTrack } from "./components/WaveformDock";

type StudioTab = "tts" | "s2v" | "clone";

const DEFAULT_PRESET = NICHE_PRESETS[0];

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>("tts");
  const [zenMode, setZenMode] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>("studio");

  // TTS Studio State
  const [script, setScript] = useState<string>(DEFAULT_PRESET.sampleScript);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(DEFAULT_PRESET.voiceId);
  const [languageLock, setLanguageLock] = useState<LanguageLock>(DEFAULT_PRESET.languageLock);
  const [expressionOverrideEnabled, setExpressionOverrideEnabled] = useState<boolean>(false);
  const [stylePrompt, setStylePrompt] = useState<string>("");
  const [emotion, setEmotion] = useState<EmotionOption>(DEFAULT_PRESET.emotion);
  const [speed, setSpeed] = useState<number>(DEFAULT_PRESET.speed);
  const [pauseMs, setPauseMs] = useState<number>(DEFAULT_PRESET.pauseMs);
  const [shortsBeatMode, setShortsBeatMode] = useState<boolean>(
    Boolean(DEFAULT_PRESET.shortsBeatMode)
  );
  const [ttsModel, setTtsModel] = useState<TtsModelId>(
    DEFAULT_PRESET.ttsModel || "gemini-3.8-flash-lite-tts"
  );
  const [broadcastMasteringEnabled, setBroadcastMasteringEnabled] = useState<boolean>(
    DEFAULT_PRESET.broadcastMastering ?? true
  );
  const [videoFormat, setVideoFormat] = useState<VideoFormatType>(
    DEFAULT_PRESET.shortsBeatMode ? "shorts" : "long"
  );
  const [videoDuration, setVideoDuration] = useState<VideoDurationBucket>(
    DEFAULT_PRESET.shortsBeatMode ? "under_1m" : "2_to_3m"
  );
  const [strictVoiceLock, setStrictVoiceLock] = useState<boolean>(
    !DEFAULT_PRESET.shortsBeatMode
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(DEFAULT_PRESET.id);

  // Generation & Error State
  const [isGenerating, setIsGenerating] = useState(false);
  const [isAiTaggingBeats, setIsAiTaggingBeats] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Audio Playback & Web Audio Analyser State
  const [activeTrack, setActiveTrack] = useState<ActiveTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);

  // IndexedDB History & Saved Custom Voices
  const [history, setHistory] = useState<VoiceoverRecord[]>([]);
  const [customVoices, setCustomVoices] = useState<SavedCustomVoice[]>(() => loadCustomVoices());

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackAnalyserRef = useRef<AnalyserNode | null>(null);
  const stageAnalyserRef = useRef<AnalyserNode | null>(null);
  const currentUrlRef = useRef<string | null>(null);
  const lastMatchedTestBlobRef = useRef<{ blob: Blob; text: string } | null>(null);

  const selectedVoice = findVoiceProfile(selectedVoiceId, customVoices);

  // Load persisted IndexedDB history on startup
  useEffect(() => {
    listVoiceovers().then((records) => setHistory(records));
  }, []);

  // Keyboard shortcut 'H' to toggle 3D Stage Zen mode (outside inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.key || typeof e.key !== "string" || e.key.toLowerCase() !== "h" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      setZenMode((prev) => {
        const next = !prev;
        setCameraPreset(next ? "hero" : "studio");
        return next;
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Cleanup object URL and AudioContext on unmount
  useEffect(() => {
    return () => {
      if (currentUrlRef.current) URL.revokeObjectURL(currentUrlRef.current);
      if (playbackCtxRef.current) {
        playbackCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Lazily bind HTMLAudioElement to Web Audio AnalyserNode on first user-triggered play
  const ensurePlaybackAnalyser = useCallback(() => {
    const audioEl = audioElRef.current;
    if (!audioEl) return;
    try {
      if (!playbackCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(audioEl);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.8;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        playbackCtxRef.current = ctx;
        playbackAnalyserRef.current = analyser;
      }
      if (playbackCtxRef.current.state === "suspended") {
        playbackCtxRef.current.resume().catch(() => {});
      }
      if (!isRecording) {
        stageAnalyserRef.current = playbackAnalyserRef.current;
      }
    } catch {
      // Fallback gracefully if MediaElementSource cannot attach
    }
  }, [isRecording]);

  const loadBlobIntoPlayer = useCallback(
    async (
      record: {
        id: string;
        title: string;
        voiceId: string;
        durationSec: number;
        wavBlob: Blob;
        sampleRate?: number;
      },
      autoplay = true
    ) => {
      if (currentUrlRef.current) {
        URL.revokeObjectURL(currentUrlRef.current);
      }
      const url = URL.createObjectURL(record.wavBlob);
      currentUrlRef.current = url;

      const peaks = await extractWaveformPeaks(record.wavBlob, 72);

      setActiveTrack({
        id: record.id,
        title: record.title,
        voiceId: record.voiceId,
        url,
        wavBlob: record.wavBlob,
        durationSec: record.durationSec,
        peaks,
        sampleRate: record.sampleRate || 24000,
      });
      setCurrentTime(0);
      setDuration(record.durationSec);

      const audioEl = audioElRef.current;
      if (audioEl) {
        audioEl.src = url;
        audioEl.playbackRate = playbackRate;
        audioEl.muted = muted;
        audioEl.load();

        if (autoplay) {
          ensurePlaybackAnalyser();
          audioEl
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }
      }
    },
    [ensurePlaybackAnalyser, muted, playbackRate]
  );

  // Core TTS Generation (Shorts Beat Director + Model Pinning + PCM Tight Cuts & Broadcast Mastering)
  const runSynthesis = useCallback(
    async (overrides?: {
      scriptText?: string;
      voiceId?: string;
      voiceDisplayName?: string;
      personaStyleOverride?: string;
      stylePromptText?: string;
      emotionVal?: EmotionOption;
      speedVal?: number;
      pauseVal?: number;
      languageLockVal?: LanguageLock;
      expressionOverrideVal?: boolean;
      beatModeVal?: boolean;
      masteringVal?: boolean;
      ttsModelVal?: TtsModelId;
      source?: "tts" | "revoice";
    }) => {
      const rawTargetScript = (overrides?.scriptText ?? script).trim();
      const targetScript = stripBeatTags(rawTargetScript);
      if (!targetScript) {
        setErrorBanner("Enter a script before generating a voiceover.");
        return;
      }

      const targetVoice = overrides?.voiceId ?? selectedVoiceId;
      const persona = findVoiceProfile(targetVoice, customVoices);
      const displaySpeakerName = overrides?.voiceDisplayName ?? persona.name;
      const lockedPersonaStyle = overrides?.personaStyleOverride ?? persona.lockedStylePrompt;
      const targetStyle = overrides?.stylePromptText ?? stylePrompt;
      const targetEmotion = overrides?.emotionVal ?? emotion;
      const targetSpeed = overrides?.speedVal ?? speed;
      const targetPause = overrides?.pauseVal ?? pauseMs;
      const targetLanguageLock = overrides?.languageLockVal ?? languageLock;
      const targetOverride = overrides?.expressionOverrideVal ?? expressionOverrideEnabled;
      const targetBeatMode = overrides?.beatModeVal ?? shortsBeatMode;
      const targetMastering = overrides?.masteringVal ?? broadcastMasteringEnabled;
      const targetTtsModel = overrides?.ttsModelVal ?? ttsModel;
      const targetSource = overrides?.source ?? "tts";

      setErrorBanner(null);
      setIsGenerating(true);

      const controller = new AbortController();
      abortRef.current = controller;

      const beats = parseScriptIntoBeats(
        rawTargetScript,
        targetBeatMode,
        getChunkCharLimit(targetBeatMode, strictVoiceLock),
        strictVoiceLock
      );
      const pcmChunks: Uint8Array[] = [];
      let detectedSampleRate = 24000;
      let lockedSampleRate: number | null = null;
      let pinnedModel = "";

      try {
        for (let i = 0; i < beats.length; i++) {
          if (controller.signal.aborted) {
            throw new DOMException("Synthesis cancelled by user.", "AbortError");
          }

          const beat = beats[i];
          const beatLabel = BEAT_ROLE_LABEL[beat.role] || "Part";

          setProgress({
            currentChunk: i + 1,
            totalChunks: beats.length,
            statusMessage:
              beats.length > 1
                ? targetBeatMode
                  ? `Synthesizing beat ${i + 1}/${beats.length} [${beatLabel}] as ${displaySpeakerName} (locked)...`
                  : `Synthesizing part ${i + 1}/${beats.length} as ${displaySpeakerName} (locked)...`
                : `Synthesizing as ${displaySpeakerName}...`,
          });

          const chunkController = new AbortController();
          let chunkTimedOut = false;
          const onUserAbort = () => chunkController.abort();
          controller.signal.addEventListener("abort", onUserAbort, { once: true });
          const timeoutTimer = window.setTimeout(() => {
            chunkTimedOut = true;
            chunkController.abort();
          }, 60000);

          let response: Response;
          try {
            response = await fetch("/api/tts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: chunkController.signal,
              body: JSON.stringify({
                text: beat.text,
                voiceName: persona.baseVoiceId,
                ttsModel: targetTtsModel,
                lockedModel: pinnedModel,
                languageLock: targetLanguageLock,
                voicePersonaStyle: lockedPersonaStyle,
                expressionOverrideEnabled: targetOverride,
                stylePrompt: targetStyle,
                emotion: targetEmotion,
                speed: targetSpeed,
                beatRole: targetBeatMode && !strictVoiceLock ? beat.role : "",
                isEnglishQuote: beat.isEnglishQuote,
                strictVoiceLock,
                totalChunks: beats.length,
              }),
            });
          } catch (fetchErr) {
            if (chunkTimedOut) {
              throw new Error(
                "Server took too long (>55s) on this part. Please retry or check your API quota/network."
              );
            }
            throw fetchErr;
          } finally {
            window.clearTimeout(timeoutTimer);
            controller.signal.removeEventListener("abort", onUserAbort);
          }

          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const attemptsNote =
              Array.isArray(data.attempts) && data.attempts.length > 0
                ? ` [${data.attempts.slice(0, 4).join(", ")}${data.attempts.length > 4 ? "…" : ""}]`
                : "";
            throw new Error(
              (data.message ||
                (response.status === 429
                  ? "Gemini API rate limit reached. Wait 15–30 seconds and retry."
                  : `Speech generation failed (HTTP ${response.status}).`)) + attemptsNote
            );
          }

          if (!pinnedModel && typeof data.model === "string" && data.model) {
            pinnedModel = data.model;
          }

          const decoded = base64ToUint8Array(data.audioBase64);
          const headerRate = extractWavSampleRate(decoded);
          const chunkRate: number =
            headerRate ||
            (typeof data.sampleRate === "number" && data.sampleRate > 0
              ? data.sampleRate
              : detectedSampleRate);
          if (lockedSampleRate === null) {
            lockedSampleRate = chunkRate;
          }
          const targetRate: number = lockedSampleRate ?? chunkRate;
          detectedSampleRate = targetRate;

          let rawPcm = extractRawPcmBytes(decoded);
          if (chunkRate !== targetRate) {
            rawPcm = resamplePcm16Mono(rawPcm, chunkRate, targetRate);
          }
          if (targetMastering || (targetBeatMode && !strictVoiceLock && targetPause <= 300)) {
            rawPcm = trimPcmSilenceAndGaps(rawPcm, {
              sampleRate: targetRate,
              maxInternalSilenceMs: Math.max(200, Math.min(340, targetPause + 40)),
              edgePadMs: targetBeatMode && !strictVoiceLock ? 35 : 75,
            });
          } else if (beats.length > 1) {
            rawPcm = trimOuterSilenceEdges(rawPcm, targetRate, 80);
          }
          pcmChunks.push(rawPcm);

          // Small inter-chunk delay to stay well within Gemini API rate limits
          if (i < beats.length - 1) {
            await new Promise<void>((resolve, reject) => {
              const t = window.setTimeout(resolve, 420);
              controller.signal.addEventListener(
                "abort",
                () => {
                  window.clearTimeout(t);
                  reject(new DOMException("Cancelled", "AbortError"));
                },
                { once: true }
              );
            });
          }
        }

        const stitchedPcm = concatenatePcmBuffers(
          pcmChunks,
          targetPause,
          detectedSampleRate,
          beats.map((b) => b.role)
        );
        let finalWavBlob = pcmToWavBlob(stitchedPcm, detectedSampleRate);
        if (targetMastering) {
          finalWavBlob = await masterShortsWavBlob(finalWavBlob);
        }

        const durationSec = Math.max(
          0.5,
          (finalWavBlob.size - 44) / (detectedSampleRate * 2)
        );

        const cleanTitle =
          targetScript.replace(/\s+/g, " ").slice(0, 48) +
          (targetScript.length > 48 ? "…" : "");

        const record: VoiceoverRecord = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: cleanTitle,
          script: rawTargetScript,
          voiceId: displaySpeakerName,
          voiceProfileId: persona.id,
          baseVoiceId: persona.baseVoiceId,
          ttsModel: targetTtsModel,
          stylePrompt: targetOverride ? targetStyle : lockedPersonaStyle,
          voicePersonaStyle: lockedPersonaStyle,
          languageLock: targetLanguageLock,
          emotion: targetEmotion,
          speed: targetSpeed,
          pauseMs: targetPause,
          expressionOverrideEnabled: targetOverride,
          shortsBeatMode: targetBeatMode,
          broadcastMasteringEnabled: targetMastering,
          durationSec,
          charCount: targetScript.length,
          chunkCount: beats.length,
          source: targetSource,
          createdAt: Date.now(),
          wavBlob: finalWavBlob,
        };

        await saveVoiceover(record);
        setHistory((prev) => [record, ...prev].slice(0, MAX_HISTORY_ITEMS));
        if (overrides?.personaStyleOverride) {
          lastMatchedTestBlobRef.current = { blob: finalWavBlob, text: targetScript };
        } else if (
          persona.isCustom &&
          finalWavBlob.size < 3_000_000 &&
          !(await hasPreviewBlob(persona.id))
        ) {
          await savePreviewBlob(persona.id, finalWavBlob);
        }
        await loadBlobIntoPlayer({ ...record, sampleRate: detectedSampleRate }, true);
        return finalWavBlob;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setErrorBanner("Voiceover generation stopped.");
        } else {
          setErrorBanner(
            err instanceof Error
              ? err.message
              : "Unexpected error while synthesizing voiceover."
          );
        }
        return null;
      } finally {
        setIsGenerating(false);
        setProgress(null);
        abortRef.current = null;
      }
    },
    [
      broadcastMasteringEnabled,
      customVoices,
      emotion,
      expressionOverrideEnabled,
      languageLock,
      loadBlobIntoPlayer,
      pauseMs,
      script,
      selectedVoiceId,
      shortsBeatMode,
      speed,
      strictVoiceLock,
      stylePrompt,
      ttsModel,
    ]
  );

  const handleCancelGeneration = () => {
    abortRef.current?.abort();
  };

  const handleSelectVoice = (id: string) => {
    const profile = findVoiceProfile(id, customVoices);
    setSelectedVoiceId(profile.id);
    setSpeed(profile.defaultSpeed);
    setLanguageLock((prev) =>
      shortsBeatMode && prev === "bn_bilingual" && profile.defaultLanguageLock === "bn"
        ? "bn_bilingual"
        : profile.defaultLanguageLock
    );
    if (profile.defaultPauseMs) {
      setPauseMs(profile.defaultPauseMs);
    }
    if (typeof profile.defaultShortsBeatMode === "boolean") {
      setShortsBeatMode(profile.defaultShortsBeatMode);
    }
    if (typeof profile.defaultBroadcastMastering === "boolean") {
      setBroadcastMasteringEnabled(profile.defaultBroadcastMastering);
    }
    if (profile.defaultTtsModel) {
      setTtsModel(profile.defaultTtsModel);
    }
    if (profile.isCustom || profile.defaultExpressionOverride || profile.defaultEmotion) {
      setEmotion(profile.defaultEmotion || "Natural");
      if (profile.defaultExpressionOverride) {
        setExpressionOverrideEnabled(true);
        setStylePrompt(profile.defaultStylePrompt || profile.lockedStylePrompt);
      } else if (profile.isCustom) {
        setExpressionOverrideEnabled(false);
        setStylePrompt("");
      }
    }
    setActivePresetId(null);
    setErrorBanner(null);
  };

  const handleApplyPreset = (preset: NichePreset) => {
    setActivePresetId(preset.id);
    setSelectedVoiceId(preset.voiceId);
    setLanguageLock(preset.languageLock);
    setEmotion(preset.emotion);
    setSpeed(preset.speed);
    setPauseMs(preset.pauseMs);
    setTtsModel(preset.ttsModel || "gemini-3.8-flash-lite-tts");
    setShortsBeatMode(Boolean(preset.shortsBeatMode));
    setBroadcastMasteringEnabled(Boolean(preset.broadcastMastering));
    if (preset.shortsBeatMode) {
      setVideoFormat("shorts");
      setVideoDuration("under_1m");
      setStrictVoiceLock(false);
    } else if (preset.id === "bangla_facts" || preset.id === "bangla_2d_golpo_preset") {
      setVideoFormat("long");
      setVideoDuration("1_to_2m");
      setStrictVoiceLock(true);
    } else {
      setVideoFormat("long");
      setVideoDuration("2_to_3m");
      setStrictVoiceLock(true);
    }
    if (preset.emotion !== "Natural") {
      setExpressionOverrideEnabled(true);
      setStylePrompt(preset.stylePrompt);
    } else {
      setExpressionOverrideEnabled(false);
      setStylePrompt("");
    }
    setScript(preset.sampleScript);
    setErrorBanner(null);
  };

  const handleApplyVideoTarget = (
    nextFormat: VideoFormatType,
    nextDuration: VideoDurationBucket,
    useBanglaDocVoice = false
  ) => {
    const resolvedDuration: VideoDurationBucket =
      nextFormat === "shorts" && nextDuration === "3_plus_m"
        ? "2_to_3m"
        : nextFormat === "long" && nextDuration === "under_1m"
          ? "1_to_2m"
          : nextDuration;

    const profile = getVideoFormatProfile(nextFormat, resolvedDuration);
    setVideoFormat(nextFormat);
    setVideoDuration(resolvedDuration);
    setEmotion(profile.emotion);
    setSpeed(profile.speed);
    setPauseMs(profile.pauseMs);
    setShortsBeatMode(profile.shortsBeatMode);
    setBroadcastMasteringEnabled(profile.broadcastMastering);
    setExpressionOverrideEnabled(profile.expressionOverride);
    setStylePrompt(profile.expressionOverride ? profile.stylePrompt : "");
    setStrictVoiceLock(
      resolvedDuration === "2_to_3m" || resolvedDuration === "3_plus_m" || nextFormat === "long"
    );

    if (useBanglaDocVoice) {
      setSelectedVoiceId("Fenrir");
      setLanguageLock("bn");
      setTtsModel("gemini-3.8-flash-lite-tts");
    }

    setActivePresetId(null);
    setErrorBanner(null);
  };

  const handleApplyToneSuggestion = (
    suggestion: ScriptToneSuggestion,
    includeVoice = false
  ) => {
    setVideoFormat(suggestion.suggestedFormat);
    setVideoDuration(suggestion.suggestedDuration);
    setEmotion(suggestion.emotion);
    setSpeed(suggestion.speed);
    setPauseMs(suggestion.pauseMs);
    setShortsBeatMode(suggestion.shortsBeatMode);
    setBroadcastMasteringEnabled(suggestion.broadcastMastering);
    setExpressionOverrideEnabled(suggestion.expressionOverride);
    setStylePrompt(suggestion.expressionOverride ? suggestion.stylePrompt : "");
    setStrictVoiceLock(
      suggestion.suggestedDuration === "2_to_3m" ||
        suggestion.suggestedDuration === "3_plus_m" ||
        suggestion.suggestedFormat === "long"
    );
    if (suggestion.recommendedLanguageLock) {
      setLanguageLock(suggestion.recommendedLanguageLock);
    }
    if (includeVoice && suggestion.recommendedVoiceId) {
      setSelectedVoiceId(suggestion.recommendedVoiceId);
    }
    setActivePresetId(null);
    setErrorBanner(null);
  };

  const handleAutoTagBeats = () => {
    if (!script.trim()) return;
    const tagged = autoTagShortsScript(script);
    setScript(tagged);
    setShortsBeatMode(true);
    setStrictVoiceLock(false);
    setActivePresetId(null);
  };

  const handleAiAutoTagBeats = async () => {
    const trimmed = script.trim();
    if (!trimmed || isAiTaggingBeats) return;
    setIsAiTaggingBeats(true);
    setErrorBanner(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);
    try {
      const resp = await fetch("/api/auto-beat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ script: trimmed }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.taggedScript) {
        throw new Error(data?.message || "AI Smart Beats analysis failed.");
      }
      setScript(data.taggedScript);
      setShortsBeatMode(true);
      setStrictVoiceLock(false);
      setActivePresetId(null);
    } catch (err) {
      setErrorBanner(
        err instanceof DOMException && err.name === "AbortError"
          ? "AI Smart Beats timed out — using instant Auto-Tag Beats instead."
          : err instanceof Error
            ? err.message
            : "Could not run AI Smart Beats."
      );
      if (err instanceof DOMException && err.name === "AbortError") {
        setScript(autoTagShortsScript(trimmed));
        setShortsBeatMode(true);
        setStrictVoiceLock(false);
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsAiTaggingBeats(false);
    }
  };

  const handleTogglePlay = () => {
    const audioEl = audioElRef.current;
    if (!audioEl || !activeTrack) return;
    ensurePlaybackAnalyser();
    if (audioEl.paused) {
      audioEl
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      audioEl.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (timeSec: number) => {
    const audioEl = audioElRef.current;
    if (!audioEl) return;
    audioEl.currentTime = timeSec;
    setCurrentTime(timeSec);
  };

  const handleCycleRate = () => {
    const rates = [1, 1.15, 1.25, 1.5, 0.85];
    const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(next);
    if (audioElRef.current) audioElRef.current.playbackRate = next;
  };

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      if (audioElRef.current) audioElRef.current.muted = next;
      return next;
    });
  };

  const handleRecordingStateChange = useCallback(
    (recording: boolean, micAnalyser: AnalyserNode | null) => {
      setIsRecording(recording);
      if (recording && micAnalyser) {
        stageAnalyserRef.current = micAnalyser;
      } else {
        stageAnalyserRef.current = playbackAnalyserRef.current;
      }
    },
    []
  );

  const handleSendTranscribedToEditor = (payload: {
    transcript: string;
    stylePrompt: string;
    voiceId: string;
    speed: number;
  }) => {
    setScript(payload.transcript);
    setStylePrompt(payload.stylePrompt);
    setExpressionOverrideEnabled(Boolean(payload.stylePrompt));
    setSelectedVoiceId(payload.voiceId);
    setSpeed(payload.speed);
    setActivePresetId(null);
    setActiveTab("tts");
    setErrorBanner(null);
  };

  const handleRevoiceNow = (payload: {
    transcript: string;
    stylePrompt: string;
    voiceId: string;
    speed: number;
  }) => {
    setScript(payload.transcript);
    setStylePrompt(payload.stylePrompt);
    const hasCustomStyle = Boolean(payload.stylePrompt);
    setExpressionOverrideEnabled(hasCustomStyle);
    setSelectedVoiceId(payload.voiceId);
    setSpeed(payload.speed);
    setActivePresetId(null);
    setActiveTab("tts");
    runSynthesis({
      scriptText: payload.transcript,
      voiceId: payload.voiceId,
      stylePromptText: payload.stylePrompt,
      expressionOverrideVal: hasCustomStyle,
      speedVal: payload.speed,
      source: "revoice",
    });
  };

  const handleApplyStyleMatch = (match: StyleMatchResult) => {
    setSelectedVoiceId(match.recommendedVoice);
    setStylePrompt(match.generatedStylePrompt);
    setExpressionOverrideEnabled(true);
    setEmotion(match.recommendedEmotion);
    setSpeed(match.recommendedSpeed);
    setPauseMs(match.recommendedPauseMs);
    setActivePresetId(null);
    setActiveTab("tts");
    setErrorBanner(null);
  };

  const handleQuickGenerateMatch = async (payload: {
    text: string;
    match: StyleMatchResult;
    voiceLabel: string;
  }) => {
    const hasBangla = /[\u0980-\u09FF]/.test(payload.text);
    const wavBlob = await runSynthesis({
      scriptText: payload.text,
      voiceId: payload.match.recommendedVoice,
      voiceDisplayName: payload.voiceLabel,
      personaStyleOverride: payload.match.generatedStylePrompt,
      stylePromptText: payload.match.generatedStylePrompt,
      emotionVal: payload.match.recommendedEmotion,
      speedVal: payload.match.recommendedSpeed,
      pauseVal: payload.match.recommendedPauseMs,
      languageLockVal: hasBangla ? "bn" : "auto",
      expressionOverrideVal: payload.match.recommendedEmotion !== "Natural",
      source: "tts",
    });
    if (wavBlob) {
      lastMatchedTestBlobRef.current = { blob: wavBlob, text: payload.text };
    }
  };

  const handleSaveMatchedVoice = (payload: {
    name: string;
    sampleText: string;
    match: StyleMatchResult;
    openStudioAfter?: boolean;
  }) => {
    const newVoice = createCustomVoiceRecord({
      name: payload.name,
      baseVoiceId: payload.match.recommendedVoice,
      narrativeStyle: payload.match.narrativeStyle,
      pitchProfile: payload.match.pitchProfile,
      cadenceProfile: payload.match.cadenceProfile,
      generatedStylePrompt: payload.match.generatedStylePrompt,
      recommendedEmotion: payload.match.recommendedEmotion,
      recommendedSpeed: payload.match.recommendedSpeed,
      recommendedPauseMs: payload.match.recommendedPauseMs,
      sampleLine: payload.sampleText,
      existingCount: customVoices.length,
    });

    const updated = [newVoice, ...customVoices];
    setCustomVoices(updated);
    persistCustomVoices(updated);

    if (lastMatchedTestBlobRef.current) {
      void savePreviewBlob(newVoice.id, lastMatchedTestBlobRef.current.blob);
    }

    setSelectedVoiceId(newVoice.id);
    setSpeed(newVoice.defaultSpeed);
    setPauseMs(newVoice.defaultPauseMs);
    setLanguageLock(newVoice.defaultLanguageLock);
    setEmotion(newVoice.defaultEmotion);
    setExpressionOverrideEnabled(false);
    setStylePrompt("");
    setActivePresetId(null);
    setErrorBanner(null);

    if (payload.openStudioAfter) {
      if (payload.sampleText.trim()) {
        setScript(payload.sampleText.trim());
      }
      setActiveTab("tts");
    }
  };

  const handleDeleteCustomVoice = (voiceId: string) => {
    const updated = customVoices.filter((v) => v.id !== voiceId);
    setCustomVoices(updated);
    persistCustomVoices(updated);
    void deletePreviewBlob(voiceId);
    if (selectedVoiceId === voiceId) {
      setSelectedVoiceId("subhajit");
    }
  };

  const handleClonedAudioReady = async (wavBlob: Blob, scriptText: string) => {
    const cleanTitle =
      scriptText.replace(/\s+/g, " ").slice(0, 48) + (scriptText.length > 48 ? "…" : "");
    const record: VoiceoverRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: cleanTitle,
      script: scriptText,
      voiceId: "External Clone",
      stylePrompt: "External zero-shot clone bridge",
      durationSec: Math.max(1, Math.round(scriptText.split(/\s+/).length / 2.4)),
      charCount: scriptText.length,
      chunkCount: 1,
      source: "clone",
      createdAt: Date.now(),
      wavBlob,
    };
    await saveVoiceover(record);
    setHistory((prev) => [record, ...prev].slice(0, MAX_HISTORY_ITEMS));
    await loadBlobIntoPlayer(record, true);
  };

  const handleDeleteHistory = async (id: string) => {
    await deleteVoiceover(id);
    setHistory((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearHistory = async () => {
    await clearVoiceovers();
    setHistory([]);
  };

  const resolveProfileForHistory = useCallback(
    (record: VoiceoverRecord) => {
      const combined = [...customVoices, ...STUDIO_VOICES];
      return (
        (record.voiceProfileId &&
          combined.find((v) => v.id === record.voiceProfileId)) ||
        combined.find(
          (v) =>
            v.id.toLowerCase() === String(record.voiceId).toLowerCase() ||
            v.name.toLowerCase() === String(record.voiceId).toLowerCase()
        ) ||
        (record.baseVoiceId && combined.find((v) => v.id === record.baseVoiceId)) ||
        STUDIO_VOICES[0]
      );
    },
    [customVoices]
  );

  const applyHistoryStyleSettings = useCallback(
    (record: VoiceoverRecord) => {
      const matched = resolveProfileForHistory(record);
      setSelectedVoiceId(matched.id);
      setLanguageLock(record.languageLock ?? matched.defaultLanguageLock);
      setEmotion(record.emotion ?? matched.defaultEmotion ?? "Natural");
      setSpeed(record.speed ?? matched.defaultSpeed);
      setPauseMs(record.pauseMs ?? matched.defaultPauseMs ?? 700);
      setTtsModel(
        record.ttsModel ?? matched.defaultTtsModel ?? "gemini-3.8-flash-lite-tts"
      );
      setShortsBeatMode(
        typeof record.shortsBeatMode === "boolean"
          ? record.shortsBeatMode
          : hasBeatTags(record.script)
      );
      if (typeof record.broadcastMasteringEnabled === "boolean") {
        setBroadcastMasteringEnabled(record.broadcastMasteringEnabled);
      } else if (typeof matched.defaultBroadcastMastering === "boolean") {
        setBroadcastMasteringEnabled(matched.defaultBroadcastMastering);
      }

      if (typeof record.expressionOverrideEnabled === "boolean") {
        setExpressionOverrideEnabled(record.expressionOverrideEnabled);
        setStylePrompt(
          record.expressionOverrideEnabled ? record.stylePrompt || "" : ""
        );
      } else if (
        record.stylePrompt &&
        record.stylePrompt !== matched.lockedStylePrompt
      ) {
        setExpressionOverrideEnabled(true);
        setStylePrompt(record.stylePrompt);
      } else {
        setExpressionOverrideEnabled(false);
        setStylePrompt("");
      }

      setActivePresetId(null);
      setErrorBanner(null);
      setZenMode(false);
      setCameraPreset("studio");
      setActiveTab("tts");
    },
    [resolveProfileForHistory]
  );

  const handleApplyHistoryStyle = (record: VoiceoverRecord) => {
    applyHistoryStyleSettings(record);
  };

  const handleLoadHistoryScript = (record: VoiceoverRecord) => {
    setScript(record.script);
    applyHistoryStyleSettings(record);
  };

  const handleSaveHistoryStyle = (record: VoiceoverRecord, customName: string) => {
    const cleanName = customName.trim();
    if (!cleanName) return;

    const matched = resolveProfileForHistory(record);
    const basePersonaStyle = record.voicePersonaStyle || matched.lockedStylePrompt;
    const overrideText = record.stylePrompt?.trim() || "";
    const lockedPrompt =
      record.expressionOverrideEnabled &&
      overrideText &&
      overrideText !== basePersonaStyle
        ? `${basePersonaStyle}. Expression direction: ${overrideText}`
        : overrideText || basePersonaStyle;

    const resolvedSpeed = record.speed ?? matched.defaultSpeed;
    const resolvedPauseMs = record.pauseMs ?? matched.defaultPauseMs ?? 700;
    const resolvedEmotion = record.emotion ?? matched.defaultEmotion ?? "Natural";
    const resolvedLang = record.languageLock ?? matched.defaultLanguageLock;
    const resolvedTtsModel =
      record.ttsModel ?? matched.defaultTtsModel ?? "gemini-3.8-flash-lite-tts";
    const resolvedShorts =
      typeof record.shortsBeatMode === "boolean"
        ? record.shortsBeatMode
        : hasBeatTags(record.script);
    const resolvedMastering =
      typeof record.broadcastMasteringEnabled === "boolean"
        ? record.broadcastMasteringEnabled
        : true;

    const newVoice = createCustomVoiceRecord({
      name: cleanName,
      baseVoiceId: record.baseVoiceId || matched.baseVoiceId,
      narrativeStyle: resolvedShorts
        ? "Saved Shorts Story Style"
        : `${matched.name} Custom Style`,
      pitchProfile: matched.tone,
      cadenceProfile: `${resolvedSpeed.toFixed(2).replace(/\.?0+$/, "")}x · ${(
        resolvedPauseMs / 1000
      ).toFixed(2)}s pause`,
      generatedStylePrompt: lockedPrompt,
      recommendedEmotion: resolvedEmotion,
      recommendedSpeed: resolvedSpeed,
      recommendedPauseMs: resolvedPauseMs,
      sampleLine: stripBeatTags(record.script).slice(0, 180),
      existingCount: customVoices.length,
      languageLock: resolvedLang,
      ttsModel: resolvedTtsModel,
      shortsBeatMode: resolvedShorts,
      broadcastMastering: resolvedMastering,
      expressionOverrideEnabled: Boolean(record.expressionOverrideEnabled),
      languageBadge: "Saved Preset",
    });

    const updated = [newVoice, ...customVoices];
    setCustomVoices(updated);
    persistCustomVoices(updated);

    if (record.wavBlob && record.wavBlob.size < 3_000_000) {
      void savePreviewBlob(newVoice.id, record.wavBlob);
    }

    setSelectedVoiceId(newVoice.id);
    setLanguageLock(newVoice.defaultLanguageLock);
    setEmotion(newVoice.defaultEmotion);
    setSpeed(newVoice.defaultSpeed);
    setPauseMs(newVoice.defaultPauseMs);
    setTtsModel(newVoice.defaultTtsModel || "gemini-3.8-flash-lite-tts");
    setShortsBeatMode(Boolean(newVoice.defaultShortsBeatMode));
    setBroadcastMasteringEnabled(Boolean(newVoice.defaultBroadcastMastering));
    setExpressionOverrideEnabled(Boolean(record.expressionOverrideEnabled));
    setStylePrompt(record.expressionOverrideEnabled ? lockedPrompt : "");
    setActivePresetId(null);
    setErrorBanner(null);
  };

  const handleToggleZen = () => {
    setZenMode((prev) => {
      const next = !prev;
      setCameraPreset(next ? "hero" : "studio");
      return next;
    });
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden text-[#eceef2]">
      {/* Full-bleed 3D Broadcast Acoustic Stage (permanent mount, zero WebGL resets) */}
      <StudioStage3D
        accentHex={selectedVoice.accentColor}
        isPlaying={isPlaying}
        isRecording={isRecording}
        isGenerating={isGenerating}
        zenMode={zenMode}
        cameraPreset={cameraPreset}
        analyserRef={stageAnalyserRef}
      />

      {/* Hidden HTML5 Audio Engine */}
      <audio
        ref={audioElRef}
        className="hidden"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      {/* Top Navigation Bar — Strict 3-Zone Contract (No backdrop-blur over WebGL) */}
      <header className="fixed top-0 inset-x-0 h-14 z-30 bg-[#0b0d13]/95 border-b border-white/[0.08] px-5 lg:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setZenMode(false);
            setActiveTab("tts");
          }}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          VoxGemini
        </a>

        {/* Zone 2: Concise Single-Line Navigation Links */}
        <nav aria-label="Studio navigation" className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: "tts", label: "TTS Studio" },
              { id: "s2v", label: "Speech-to-Voice" },
              { id: "clone", label: "Style Match & Clone" },
            ] as { id: StudioTab; label: string }[]
          ).map((item) => {
            const active = !zenMode && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setZenMode(false);
                  setCameraPreset("studio");
                  setActiveTab(item.id);
                }}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 cursor-pointer ${
                  active
                    ? "text-white border-[#e09f3e]"
                    : "text-[#8d94a6] hover:text-white border-transparent"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleToggleZen}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.09] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {zenMode ? "Open Studio" : "Stage View"}
          </button>
        </div>
      </header>

      {/* Main Studio Workspace Overlay (pointer-events-none so open 3D stage stays interactive!) */}
      {!zenMode && (
        <main className="relative z-10 pt-20 pb-28 px-4 sm:px-6 lg:px-8 max-w-[1460px] mx-auto pointer-events-none">
          <div className="flex flex-col lg:flex-row gap-6 items-stretch">
            {/* LEFT COLUMN: Primary Studio Console */}
            <section className="w-full lg:w-[660px] xl:w-[730px] shrink-0 pointer-events-auto">
              <div className="bg-[#0e1017]/95 border border-white/[0.08] rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5">
                {/* Inline Error / Rate-Limit Alert */}
                {errorBanner && (
                  <div
                    role="alert"
                    className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs text-red-200 leading-relaxed"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span>{errorBanner}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setErrorBanner(null)}
                      aria-label="Dismiss error"
                      className="text-red-300 hover:text-white p-0.5 cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {activeTab === "tts" && (
                  <TtsStudioTab
                    script={script}
                    stylePrompt={stylePrompt}
                    emotion={emotion}
                    speed={speed}
                    pauseMs={pauseMs}
                    languageLock={languageLock}
                    ttsModel={ttsModel}
                    expressionOverrideEnabled={expressionOverrideEnabled}
                    shortsBeatMode={shortsBeatMode}
                    broadcastMasteringEnabled={broadcastMasteringEnabled}
                    videoFormat={videoFormat}
                    videoDuration={videoDuration}
                    selectedVoice={selectedVoice}
                    customVoices={customVoices}
                    activePresetId={activePresetId}
                    isGenerating={isGenerating}
                    progress={progress}
                    onSelectVoice={handleSelectVoice}
                    onDeleteCustomVoice={handleDeleteCustomVoice}
                    onChangeScript={(val) => {
                      setScript(val);
                      setActivePresetId(null);
                    }}
                    onChangeStylePrompt={(val) => {
                      setStylePrompt(val);
                      setActivePresetId(null);
                    }}
                    onChangeEmotion={setEmotion}
                    onChangeSpeed={setSpeed}
                    onChangePauseMs={setPauseMs}
                    onChangeLanguageLock={setLanguageLock}
                    onChangeTtsModel={(val) => {
                      setTtsModel(val);
                      setActivePresetId(null);
                    }}
                    onToggleExpressionOverride={setExpressionOverrideEnabled}
                    onToggleShortsBeatMode={(enabled) => {
                      setShortsBeatMode(enabled);
                      if (enabled) {
                        setStrictVoiceLock(false);
                      }
                    }}
                    strictVoiceLock={strictVoiceLock}
                    onToggleStrictVoiceLock={(enabled) => {
                      setStrictVoiceLock(enabled);
                      if (enabled) {
                        setShortsBeatMode(false);
                      }
                    }}
                    onToggleBroadcastMastering={setBroadcastMasteringEnabled}
                    onAutoTagBeats={handleAutoTagBeats}
                    onAiAutoTagBeats={handleAiAutoTagBeats}
                    isAiTaggingBeats={isAiTaggingBeats}
                    onApplyPreset={handleApplyPreset}
                    onApplyVideoTarget={handleApplyVideoTarget}
                    onApplyToneSuggestion={handleApplyToneSuggestion}
                    onGenerate={() => runSynthesis()}
                    onCancelGeneration={handleCancelGeneration}
                    onError={(msg) => setErrorBanner(msg)}
                  />
                )}

                {activeTab === "s2v" && (
                  <SpeechToVoiceTab
                    selectedVoice={selectedVoice}
                    isRecording={isRecording}
                    isGenerating={isGenerating}
                    onRecordingStateChange={handleRecordingStateChange}
                    onError={(msg) => setErrorBanner(msg)}
                    onSendToEditor={handleSendTranscribedToEditor}
                    onRevoiceNow={handleRevoiceNow}
                  />
                )}

                {activeTab === "clone" && (
                  <StyleCloneTab
                    isGenerating={isGenerating}
                    onApplyStyleMatch={handleApplyStyleMatch}
                    onQuickGenerateMatch={handleQuickGenerateMatch}
                    onSaveMatchedVoice={handleSaveMatchedVoice}
                    onGoToTtsStudio={() => setActiveTab("tts")}
                    onClonedAudioReady={handleClonedAudioReady}
                    onError={(msg) => setErrorBanner(msg)}
                  />
                )}
              </div>
            </section>

            {/* RIGHT COLUMN: Open Interactive 3D Stage Viewport (Top) + Compact Voice/History Drawer (Bottom) */}
            <aside className="flex-1 min-w-0 flex flex-col justify-between gap-5">
              {/* Unobstructed Interactive 3D Stage Window — drag & zoom the 3D Condenser Mic directly */}
              <div className="relative min-h-[260px] lg:min-h-[340px] flex-1 pointer-events-none flex items-end justify-between p-2">
                <div className="pointer-events-none text-xs text-[#9da4b6] bg-[#0b0d13]/85 border border-white/[0.07] rounded-lg px-3 py-1.5">
                  <span className="text-[#f1f3f7] font-medium">{selectedVoice.name}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>{selectedVoice.tone}</span>
                  <span className="hidden sm:inline mx-1.5" aria-hidden="true">·</span>
                  <span className="hidden sm:inline text-[#7e8599]">Drag to orbit 3D rig</span>
                </div>

                <div className="pointer-events-auto flex items-center gap-1 bg-[#0b0d13]/90 border border-white/[0.08] p-1 rounded-lg">
                  <Camera className="w-3.5 h-3.5 text-[#8d94a6] ml-1.5 mr-0.5 shrink-0" />
                  {(
                    [
                      { id: "studio", label: "Stage" },
                      { id: "capsule", label: "Capsule" },
                      { id: "wide", label: "Wide" },
                    ] as { id: StageCameraPreset; label: string }[]
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => setCameraPreset(cam.id)}
                      className={`px-2 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        cameraPreset === cam.id
                          ? "bg-white/[0.12] text-white font-medium"
                          : "text-[#8d94a6] hover:text-white"
                      }`}
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Voice Library & Local IndexedDB History Drawer */}
              <div className="pointer-events-auto">
                <VoiceLibraryDrawer
                  selectedVoiceId={selectedVoiceId}
                  customVoices={customVoices}
                  history={history}
                  activeTrackId={activeTrack?.id || null}
                  onSelectVoice={handleSelectVoice}
                  onDeleteCustomVoice={handleDeleteCustomVoice}
                  onPlayHistory={(rec) => loadBlobIntoPlayer(rec, true)}
                  onApplyHistoryStyle={handleApplyHistoryStyle}
                  onSaveHistoryStyle={handleSaveHistoryStyle}
                  onLoadHistoryScript={handleLoadHistoryScript}
                  onDeleteHistory={handleDeleteHistory}
                  onClearHistory={handleClearHistory}
                  onError={(msg) => setErrorBanner(msg)}
                />
              </div>
            </aside>
          </div>
        </main>
      )}

      {/* Unified Bottom Waveform Player & Stage Control Dock */}
      <WaveformDock
        track={activeTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        playbackRate={playbackRate}
        muted={muted}
        accentColor={selectedVoice.accentColor}
        zenMode={zenMode}
        cameraPreset={cameraPreset}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeek}
        onCycleRate={handleCycleRate}
        onToggleMute={handleToggleMute}
        onToggleZen={handleToggleZen}
        onSelectCamera={setCameraPreset}
        onError={(msg) => setErrorBanner(msg)}
      />
    </div>
  );
}
