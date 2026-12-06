import { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  Trash2,
  Layers,
  Loader2,
  Lock,
  Sliders,
  Volume2,
  Globe,
  Sparkles,
  X,
  Wand2,
  AudioWaveform,
  Cpu,
} from "lucide-react";
import {
  EMOTION_OPTIONS,
  LONG_MULTICHUNK_EN_SAMPLE,
  LONG_MULTICHUNK_SAMPLE,
  NICHE_PRESETS,
  QUICK_STYLE_SNIPPETS,
  STUDIO_VOICES,
  TTS_MODEL_OPTIONS,
  VIDEO_FORMAT_PROFILES,
  getVideoFormatProfile,
  type EmotionOption,
  type LanguageLock,
  type NichePreset,
  type TtsModelId,
  type VideoDurationBucket,
  type VideoFormatType,
  type VoiceProfile,
} from "../data/voices";
import {
  estimateSpeechSeconds,
  formatDuration,
} from "../lib/audioEngine";
import { getOrFetchVoicePreview } from "../lib/previewCacheDb";
import {
  BEAT_TAGS,
  getChunkCharLimit,
  hasBeatTags,
  parseScriptIntoBeats,
  stripBeatTags,
} from "../lib/shortsBeats";
import {
  analyzeScriptTone,
  analyzeScriptToneWithAI,
  type ScriptToneSuggestion,
} from "../lib/scriptToneAdvisor";

export interface GenerationProgress {
  currentChunk: number;
  totalChunks: number;
  statusMessage: string;
}

interface TtsStudioTabProps {
  script: string;
  stylePrompt: string;
  emotion: EmotionOption;
  speed: number;
  pauseMs: number;
  languageLock: LanguageLock;
  ttsModel: TtsModelId;
  expressionOverrideEnabled: boolean;
  shortsBeatMode: boolean;
  broadcastMasteringEnabled: boolean;
  videoFormat: VideoFormatType;
  videoDuration: VideoDurationBucket;
  selectedVoice: VoiceProfile;
  customVoices: VoiceProfile[];
  activePresetId: string | null;
  isGenerating: boolean;
  progress: GenerationProgress | null;
  onSelectVoice: (voiceId: string) => void;
  onDeleteCustomVoice: (voiceId: string) => void;
  onChangeScript: (val: string) => void;
  onChangeStylePrompt: (val: string) => void;
  onChangeEmotion: (val: EmotionOption) => void;
  onChangeSpeed: (val: number) => void;
  onChangePauseMs: (val: number) => void;
  onChangeLanguageLock: (val: LanguageLock) => void;
  onChangeTtsModel: (val: TtsModelId) => void;
  onToggleExpressionOverride: (enabled: boolean) => void;
  onToggleShortsBeatMode: (enabled: boolean) => void;
  strictVoiceLock: boolean;
  onToggleStrictVoiceLock: (enabled: boolean) => void;
  onToggleBroadcastMastering: (enabled: boolean) => void;
  onAutoTagBeats: () => void;
  onAiAutoTagBeats: () => void;
  isAiTaggingBeats: boolean;
  onApplyPreset: (preset: NichePreset) => void;
  onApplyVideoTarget: (
    format: VideoFormatType,
    duration: VideoDurationBucket,
    useBanglaDocVoice?: boolean
  ) => void;
  onApplyToneSuggestion: (
    suggestion: ScriptToneSuggestion,
    includeVoice?: boolean
  ) => void;
  onGenerate: () => void;
  onCancelGeneration: () => void;
  onError?: (message: string) => void;
}

export function TtsStudioTab({
  script,
  stylePrompt,
  emotion,
  speed,
  pauseMs,
  languageLock,
  ttsModel,
  expressionOverrideEnabled,
  shortsBeatMode,
  broadcastMasteringEnabled,
  videoFormat,
  videoDuration,
  selectedVoice,
  customVoices,
  activePresetId,
  isGenerating,
  progress,
  onSelectVoice,
  onDeleteCustomVoice,
  onChangeScript,
  onChangeStylePrompt,
  onChangeEmotion,
  onChangeSpeed,
  onChangePauseMs,
  onChangeLanguageLock,
  onChangeTtsModel,
  onToggleExpressionOverride,
  onToggleShortsBeatMode,
  strictVoiceLock,
  onToggleStrictVoiceLock,
  onToggleBroadcastMastering,
  onAutoTagBeats,
  onAiAutoTagBeats,
  isAiTaggingBeats,
  onApplyPreset,
  onApplyVideoTarget,
  onApplyToneSuggestion,
  onGenerate,
  onCancelGeneration,
  onError,
}: TtsStudioTabProps) {
  const [isPlayingRefPreview, setIsPlayingRefPreview] = useState(false);
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [isAnalyzingStory, setIsAnalyzingStory] = useState(false);
  const [aiToneState, setAiToneState] = useState<{
    scriptSnapshot: string;
    suggestion: ScriptToneSuggestion;
  } | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const scriptEditorRef = useRef<HTMLTextAreaElement | null>(null);

  const spokenText = stripBeatTags(script);
  const charCount = spokenText.length;
  const estSeconds = estimateSpeechSeconds(spokenText, speed);
  const plannedBeats = parseScriptIntoBeats(
    script,
    shortsBeatMode,
    getChunkCharLimit(shortsBeatMode, strictVoiceLock),
    strictVoiceLock
  );
  const willChunk = plannedBeats.length > 1;
  const scriptHasTags = hasBeatTags(script);
  const instantSuggestion = analyzeScriptTone(script, videoFormat);
  const toneSuggestion =
    aiToneState && aiToneState.scriptSnapshot === script.trim()
      ? aiToneState.suggestion
      : instantSuggestion;
  const isSuggestionApplied = Boolean(
    toneSuggestion &&
      emotion === toneSuggestion.emotion &&
      Math.abs(speed - toneSuggestion.speed) < 0.01 &&
      pauseMs === toneSuggestion.pauseMs &&
      videoFormat === toneSuggestion.suggestedFormat &&
      videoDuration === toneSuggestion.suggestedDuration
  );
  const isRecommendedVoiceActive = Boolean(
    toneSuggestion &&
      selectedVoice.id.toLowerCase() === toneSuggestion.recommendedVoiceId.toLowerCase()
  );

  const handleDeepAnalyzeStory = async () => {
    const trimmed = script.trim();
    if (trimmed.length < 24 || isAnalyzingStory) return;
    setIsAnalyzingStory(true);
    try {
      const result = await analyzeScriptToneWithAI(trimmed, videoFormat);
      setAiToneState({ scriptSnapshot: trimmed, suggestion: result });
    } catch (err) {
      onError?.(
        err instanceof Error ? err.message : "Could not complete AI story analysis."
      );
    } finally {
      setIsAnalyzingStory(false);
    }
  };

  const progressPct =
    progress && progress.totalChunks > 0
      ? Math.round((progress.currentChunk / progress.totalChunks) * 100)
      : 0;

  const handleInsertBeatTag = (tag: string) => {
    const textarea = scriptEditorRef.current;
    if (!shortsBeatMode) {
      onToggleShortsBeatMode(true);
    }
    if (!textarea) {
      const next = script.trim() ? `${script.trimEnd()}\n\n${tag} ` : `${tag} `;
      onChangeScript(next);
      return;
    }
    const start = textarea.selectionStart ?? script.length;
    const end = textarea.selectionEnd ?? script.length;
    const before = script.slice(0, start);
    const after = script.slice(end);
    const needsNewline = before.length > 0 && !before.endsWith("\n");
    const insertText = `${needsNewline ? "\n\n" : ""}${tag} `;
    const nextValue = `${before}${insertText}${after}`;
    onChangeScript(nextValue);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const pos = before.length + insertText.length;
      textarea.setSelectionRange(pos, pos);
    });
  };

  const banglaCast = STUDIO_VOICES.filter((v) => v.category === "Bangla YouTube");

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, []);

  // Stop active preview when switching speaker
  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setIsPlayingRefPreview(false);
  }, [selectedVoice.id]);

  const handleToggleVoicePreview = async () => {
    if (isPlayingRefPreview && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setIsPlayingRefPreview(false);
      return;
    }

    // Play uploaded reference MP3 directly when available (Subhajit & Ashwat)
    if (selectedVoice.referenceAudioUrl) {
      const audio = previewAudioRef.current || new Audio();
      previewAudioRef.current = audio;
      audio.src = selectedVoice.referenceAudioUrl;
      audio.onended = () => setIsPlayingRefPreview(false);
      audio.onerror = () => setIsPlayingRefPreview(false);
      try {
        await audio.play();
        setIsPlayingRefPreview(true);
      } catch {
        setIsPlayingRefPreview(false);
      }
      return;
    }

    // Otherwise play cached preview or synthesize once & save permanently
    setIsTestingVoice(true);
    try {
      const { url } = await getOrFetchVoicePreview(selectedVoice);
      const audio = previewAudioRef.current || new Audio();
      previewAudioRef.current = audio;
      audio.src = url;
      audio.onended = () => setIsPlayingRefPreview(false);
      audio.onerror = () => setIsPlayingRefPreview(false);
      await audio.play();
      setIsPlayingRefPreview(true);
    } catch (err) {
      onError?.(
        err instanceof Error ? err.message : "Failed to play voice preview."
      );
      setIsPlayingRefPreview(false);
    } finally {
      setIsTestingVoice(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Active Speaker Identity Bar — Always shows WHO is generating the voice */}
      <div className="bg-[#090a0e] border border-white/[0.09] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold text-sm text-[#090a0e] shrink-0"
            style={{ backgroundColor: selectedVoice.accentColor }}
            aria-hidden="true"
          >
            {selectedVoice.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#8d94a6]">Active Speaker:</span>
              <span className="text-sm font-semibold text-white">{selectedVoice.name}</span>
              <span className="text-[11px] font-mono text-[#9da4b6] bg-white/[0.05] px-2 py-0.5 rounded-md">
                {selectedVoice.gender} · {selectedVoice.register}
              </span>
              {selectedVoice.id !== selectedVoice.baseVoiceId && (
                <span className="text-[11px] text-[#e09f3e]">
                  via {selectedVoice.baseVoiceId}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#8d94a6] truncate mt-0.5">
              {selectedVoice.subtitle} — {selectedVoice.tone}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleVoicePreview}
          disabled={isTestingVoice}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[#eceef2] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {isTestingVoice ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e09f3e]" />
              <span>Loading sample...</span>
            </>
          ) : isPlayingRefPreview ? (
            <>
              <Square className="w-3 h-3 fill-current text-[#e09f3e]" />
              <span>Stop Preview</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 text-[#e09f3e]" />
              <span>
                {selectedVoice.referenceAudioUrl ? "Play Reference Clip" : "Preview Voice"}
              </span>
            </>
          )}
        </button>
      </div>

      {/* Bangla YouTube Quick Cast Strip (including Subhajit & Ashwat) */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9da4b6]">
            Bangla YouTube Cast (One-Click Select)
          </h2>
          <span className="text-[11px] text-[#7e8599]">
            More voices in right panel →
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {banglaCast.map((voice) => {
            const active = selectedVoice.id === voice.id;
            return (
              <button
                key={voice.id}
                type="button"
                onClick={() => onSelectVoice(voice.id)}
                className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? "bg-[#e09f3e]/14 border-[#e09f3e]/60 text-white"
                    : "bg-white/[0.025] border-white/[0.07] text-[#cfd4df] hover:bg-white/[0.05]"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: voice.accentColor }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold truncate">{voice.name}</span>
                  {voice.referenceAudioUrl && (
                    <span className="text-[10px] font-mono text-[#e09f3e] ml-auto shrink-0">
                      REF
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#8d94a6] truncate mt-0.5">
                  {voice.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* User's Saved Custom Voices (from Style Match & Clone) */}
      {customVoices.length > 0 && (
        <div className="border-t border-white/[0.07] pt-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#e09f3e]">
              My Saved Custom Voices ({customVoices.length})
            </h2>
            <span className="text-[11px] text-[#7e8599]">Saved from Style Match</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {customVoices.map((voice) => {
              const active = selectedVoice.id === voice.id;
              return (
                <div
                  key={voice.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectVoice(voice.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectVoice(voice.id);
                    }
                  }}
                  className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer relative group ${
                    active
                      ? "bg-[#e09f3e]/14 border-[#e09f3e]/60 text-white"
                      : "bg-white/[0.025] border-white/[0.07] text-[#cfd4df] hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex items-center gap-1.5 pr-4">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: voice.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold truncate">{voice.name}</span>
                  </div>
                  <div className="text-[11px] text-[#8d94a6] truncate mt-0.5">
                    via {voice.baseVoiceId} · {voice.subtitle}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${voice.name}`}
                    title={`Remove ${voice.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCustomVoice(voice.id);
                    }}
                    className="absolute top-1.5 right-1.5 p-1 rounded text-[#7e8599] hover:text-red-400 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* YouTube Niche Presets (Script + Voice + Pacing) */}
      <div className="border-t border-white/[0.07] pt-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9da4b6]">
            Channel Example Presets & Demo Scripts
          </h2>
          <span className="text-[11px] text-[#7e8599]">Loads speaker + script</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {NICHE_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={`text-left px-3.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#e09f3e]/12 border-[#e09f3e]/50 text-white"
                    : "bg-white/[0.02] border-white/[0.07] text-[#cfd4df] hover:bg-white/[0.05] hover:border-white/[0.14]"
                }`}
              >
                <div className="text-xs font-semibold truncate">{preset.label}</div>
                <div className="text-[11px] text-[#8d94a6] mt-0.5 flex items-center gap-1.5">
                  <span>{preset.language}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{preset.voiceId}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{preset.speed.toFixed(2)}x</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Script Editor Surface */}
      <div className="border-t border-white/[0.07] pt-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <label htmlFor="tts-script-editor" className="text-sm font-semibold text-[#eceef2]">
              Voiceover Script
            </label>
            {willChunk && (
              <span className="inline-flex items-center gap-1 text-xs text-[#e09f3e] font-mono tabular-nums">
                <Layers className="w-3.5 h-3.5" />
                {strictVoiceLock
                  ? `${plannedBeats.length} voice-locked parts`
                  : shortsBeatMode
                    ? `${plannedBeats.length} locked beats`
                    : `${plannedBeats.length} locked parts`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs text-[#8d94a6] font-mono tabular-nums">
            <span>{charCount.toLocaleString()} chars</span>
            <span aria-hidden="true">·</span>
            <span>~{formatDuration(estSeconds)}</span>
            {script.trim().length > 0 && (
              <button
                type="button"
                onClick={() => onChangeScript("")}
                aria-label="Clear script"
                className="text-[#8d94a6] hover:text-red-400 transition-colors cursor-pointer p-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Shorts Beat Director & Mastering Control Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 py-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={shortsBeatMode}
              onClick={() => onToggleShortsBeatMode(!shortsBeatMode)}
              title="প্রতিটি [hook], [dialogue], [suspense], [whisper], [twist] বিটে আলাদা এক্সপ্রেশন ও স্পিডে অডিও বানায়"
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                shortsBeatMode
                  ? "bg-[#e09f3e] text-[#090a0e] border-[#e09f3e] font-semibold"
                  : "bg-white/[0.04] text-[#cfd4df] border-white/[0.09] hover:bg-white/[0.09]"
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>Shorts Beat Mode {shortsBeatMode ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={strictVoiceLock}
              onClick={() => onToggleStrictVoiceLock(!strictVoiceLock)}
              title="3+ মিনিটের বড় স্ক্রিপ্টে বিট-পরিবর্তন ছাড়াই সব অংশে হুবহু একই ফ্ল্যাট টোন ও কণ্ঠস্বর ধরে রাখে"
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                strictVoiceLock
                  ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45 font-semibold"
                  : "bg-white/[0.04] text-[#8d94a6] border-white/[0.09] hover:text-white"
              }`}
            >
              <Lock className="w-3 h-3 text-emerald-400" />
              <span>3-Min Voice Lock {strictVoiceLock ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={broadcastMasteringEnabled}
              onClick={() => onToggleBroadcastMastering(!broadcastMasteringEnabled)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                broadcastMasteringEnabled
                  ? "bg-white/[0.12] text-white border-[#e09f3e]/50"
                  : "bg-white/[0.04] text-[#8d94a6] border-white/[0.09] hover:text-white"
              }`}
            >
              <AudioWaveform className="w-3 h-3 text-[#e09f3e]" />
              <span>Broadcast EQ &amp; Tight Cuts {broadcastMasteringEnabled ? "ON" : "OFF"}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onAutoTagBeats}
              disabled={!script.trim() || isAiTaggingBeats}
              title="Instant offline tagging: [hook], [curiosity], [story], [dialogue], [fact], [suspense], [twist], [whisper], [quote], [moral]"
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-[#e09f3e]/20 text-[#e09f3e] border border-[#e09f3e]/30 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Wand2 className="w-3 h-3" />
              <span>Auto-Tag Beats</span>
            </button>
            <button
              type="button"
              onClick={onAiAutoTagBeats}
              disabled={!script.trim() || isAiTaggingBeats || isGenerating}
              title="AI reads the entire story and places beats naturally at every emotional turn without changing a single word"
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#e09f3e]/14 hover:bg-[#e09f3e]/25 text-[#f6d58e] border border-[#e09f3e]/40 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              {isAiTaggingBeats ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Tagging Story...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3" />
                  <span>AI Smart Beats</span>
                </>
              )}
            </button>
            {scriptHasTags && (
              <button
                type="button"
                onClick={() => onChangeScript(stripBeatTags(script))}
                className="px-2 py-1 rounded-lg text-[11px] text-[#8d94a6] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear Tags
              </button>
            )}
          </div>
        </div>

        {shortsBeatMode && (
          <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs">
            <span className="text-[11px] text-[#7e8599] mr-1">Insert beat:</span>
            {BEAT_TAGS.map((item) => (
              <button
                key={item.role}
                type="button"
                title={`${item.tag} — ${item.hint}`}
                onClick={() => handleInsertBeatTag(item.tag)}
                className="px-2 py-1 rounded-md text-[11px] font-mono bg-white/[0.04] hover:bg-white/[0.1] text-[#cfd4df] hover:text-white border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={scriptEditorRef}
          id="tts-script-editor"
          rows={6}
          value={script}
          onChange={(e) => onChangeScript(e.target.value)}
          placeholder="এখানে আপনার বাংলা বা English স্ক্রিপ্ট লিখুন বা পেস্ট করুন। Shorts Beat Mode চালু থাকলে [hook], [curiosity], [story], [dialogue], [fact], [suspense], [twist], [whisper], [quote], [moral] ট্যাগ দিয়ে একই স্পিকারে ভিন্ন ভিন্ন এক্সপ্রেশনে অডিও বানাতে পারবেন।"
          className="w-full bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-4 py-3 text-[15px] leading-relaxed text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none resize-y"
        />

        {toneSuggestion && (
          <div className="bg-[#090a0e] border border-[#e09f3e]/30 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e09f3e]">
                    <Sparkles className="w-3 h-3" />
                    <span>
                      {toneSuggestion.source === "ai"
                        ? "AI Full-Story Analysis:"
                        : "Story Tone Advisor:"}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-white">
                    {toneSuggestion.headlineBn}
                  </span>
                  <span className="text-[11px] font-mono text-[#9da4b6]">
                    · {toneSuggestion.suggestedFormat === "shorts" ? "Shorts" : "Long 16:9"} (
                    {toneSuggestion.suggestedDuration === "under_1m"
                      ? "< 1m"
                      : toneSuggestion.suggestedDuration === "1_to_2m"
                        ? "1–2m"
                        : toneSuggestion.suggestedDuration === "2_to_3m"
                          ? "2–3m"
                          : "3–5+m"}
                    )
                  </span>
                </div>

                <div className="text-[11px] text-[#cfd4df] font-medium">
                  {toneSuggestion.storyArcBn}
                  <span className="text-[#8d94a6] font-normal">
                    {" "}
                    · Best voice: <span className="text-[#e09f3e]">{toneSuggestion.recommendedVoiceLabel}</span>
                  </span>
                </div>

                <p className="text-[11px] text-[#9da4b6] leading-relaxed">
                  {toneSuggestion.reasonBn}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={handleDeepAnalyzeStory}
                disabled={isAnalyzingStory || isGenerating}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-[#cfd4df] hover:text-white border border-white/[0.1] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isAnalyzingStory ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-[#e09f3e]" />
                    <span>Reading full story...</span>
                  </>
                ) : toneSuggestion.source === "ai" ? (
                  <>
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">AI Read Complete · Re-check</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-[#e09f3e]" />
                    <span>AI Deep Read (পুরো গল্প পড়ুন)</span>
                  </>
                )}
              </button>

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                {!isRecommendedVoiceActive && (
                  <button
                    type="button"
                    onClick={() => onApplyToneSuggestion(toneSuggestion, true)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-[#e09f3e]/18 text-[#e09f3e] border border-[#e09f3e]/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Apply Tone + {toneSuggestion.recommendedVoiceLabel}
                  </button>
                )}

                {isSuggestionApplied ? (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 whitespace-nowrap shrink-0">
                    Tone Applied ✓
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onApplyToneSuggestion(toneSuggestion, false)}
                    className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#e09f3e]/16 hover:bg-[#e09f3e] text-[#e09f3e] hover:text-[#090a0e] border border-[#e09f3e]/45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Apply {toneSuggestion.emotion}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[#8d94a6]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#6f7689]">Load sample:</span>
            <button
              type="button"
              onClick={() => {
                const preset = NICHE_PRESETS.find((p) => p.id === "shorts_storyteller");
                if (preset) onApplyPreset(preset);
              }}
              className="text-[#e09f3e] hover:text-[#eab054] font-medium underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Shorts Story (48 Laws)
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                const preset = NICHE_PRESETS.find((p) => p.id === "bangla_facts");
                if (preset) onApplyPreset(preset);
              }}
              className="text-[#cfd4df] hover:text-[#e09f3e] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              বাংলা তথ্যচিত্র
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                const preset = NICHE_PRESETS.find((p) => p.id === "wildlife");
                if (preset) onApplyPreset(preset);
              }}
              className="text-[#cfd4df] hover:text-[#e09f3e] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Wildlife Doc (EN)
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onChangeScript(selectedVoice.sampleLine)}
              className="text-[#cfd4df] hover:text-[#e09f3e] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {selectedVoice.name}&apos;s Line
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onChangeScript(LONG_MULTICHUNK_SAMPLE)}
              className="text-[#cfd4df] hover:text-[#e09f3e] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Long Bangla
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onChangeScript(LONG_MULTICHUNK_EN_SAMPLE)}
              className="text-[#cfd4df] hover:text-[#e09f3e] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Long English
            </button>
          </div>
          <span className="font-mono text-[11px] text-[#6f7689]">
            MP3 (192kbps) &amp; WAV export
          </span>
        </div>
      </div>

      {/* Voice Lock & Language Lock Bar (Guarantees consistent voice & zero English accent bleed) */}
      <div className="border-t border-white/[0.07] pt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <h2 className="text-sm font-semibold text-[#eceef2]">Voice &amp; Language Lock</h2>
          </div>
          <span className="text-[11px] text-emerald-300/90 font-mono">
            {shortsBeatMode
              ? "Scene beats active · Speaker locked"
              : expressionOverrideEnabled
                ? "Custom expression active"
                : "Locked · Voice will not change mid-script"}
          </span>
        </div>

        {/* Bangla Documentary Video Format & Length Optimizer */}
        {(() => {
          const durationChoices = VIDEO_FORMAT_PROFILES.filter(
            (p) => p.format === videoFormat
          );
          const activeTarget = getVideoFormatProfile(videoFormat, videoDuration);
          const isUsingBanglaFactsVoice =
            selectedVoice.baseVoiceId === "Fenrir" && languageLock === "bn";
          return (
            <div className="bg-[#090a0e] border border-white/[0.08] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#f1f3f7]">
                    বাংলা তথ্যচিত্র · Format &amp; Length Voice Tuner
                  </span>
                  <p className="text-[11px] text-[#8d94a6] mt-0.5">
                    ভিডিও Shorts নাকি Long এবং কত মিনিট—সিলেক্ট করলেই স্পিড, পজ ও টোন অটোমেটিক পারফেক্ট হবে
                  </p>
                </div>
                {!isUsingBanglaFactsVoice && (
                  <button
                    type="button"
                    onClick={() => onApplyVideoTarget(videoFormat, videoDuration, true)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#e09f3e]/15 hover:bg-[#e09f3e]/25 text-[#e09f3e] border border-[#e09f3e]/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Switch to বাংলা তথ্যচিত্র (Fenrir)
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <div className="sm:col-span-5 grid grid-cols-2 gap-1.5 bg-white/[0.03] p-1 rounded-xl border border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => onApplyVideoTarget("shorts", videoDuration)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      videoFormat === "shorts"
                        ? "bg-[#e09f3e] text-[#090a0e] font-semibold"
                        : "text-[#cfd4df] hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    YouTube Shorts
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyVideoTarget("long", videoDuration)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      videoFormat === "long"
                        ? "bg-[#e09f3e] text-[#090a0e] font-semibold"
                        : "text-[#cfd4df] hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    Long Video (16:9)
                  </button>
                </div>

                <div className="sm:col-span-7 flex flex-wrap gap-1.5">
                  {durationChoices.map((choice) => {
                    const selected = choice.duration === activeTarget.duration;
                    return (
                      <button
                        key={`${choice.format}-${choice.duration}`}
                        type="button"
                        onClick={() => onApplyVideoTarget(videoFormat, choice.duration)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          selected
                            ? "bg-[#e09f3e]/16 border-[#e09f3e]/60 text-white font-semibold"
                            : "bg-white/[0.025] border-white/[0.08] text-[#cfd4df] hover:bg-white/[0.06]"
                        }`}
                      >
                        <span>{choice.buttonLabel}</span>
                        {choice.badgeText && (
                          <span className="text-[10px] font-mono text-[#e09f3e]">
                            · {choice.badgeText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[11px] text-[#9da4b6]">
                <span>{activeTarget.tip}</span>
                <span className="font-mono text-[#e09f3e] shrink-0">
                  {activeTarget.emotion} · {activeTarget.speed.toFixed(2)}x · {(activeTarget.pauseMs / 1000).toFixed(2)}s
                </span>
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="tts-model-select" className="flex items-center gap-1.5 text-xs text-[#9da4b6] mb-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#e09f3e]" />
              <span>Voice Engine (TTS Model)</span>
            </label>
            <select
              id="tts-model-select"
              value={ttsModel}
              onChange={(e) => onChangeTtsModel(e.target.value as TtsModelId)}
              className="w-full bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-3 py-2 text-xs text-[#eceef2] focus:outline-none cursor-pointer"
            >
              {TTS_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="language-lock-select" className="flex items-center gap-1.5 text-xs text-[#9da4b6] mb-1.5">
              <Globe className="w-3.5 h-3.5 text-[#e09f3e]" />
              <span>Accent / Language Lock</span>
            </label>
            <select
              id="language-lock-select"
              value={languageLock}
              onChange={(e) => onChangeLanguageLock(e.target.value as LanguageLock)}
              className="w-full bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-3 py-2 text-xs text-[#eceef2] focus:outline-none cursor-pointer"
            >
              <option value="bn_bilingual">বাংলা + Crisp English Quotes (Same Speaker)</option>
              <option value="bn">বাংলা (Strict Bengali · No English Accent)</option>
              <option value="auto">Auto-Detect Script Language</option>
              <option value="en">English (Studio Lock)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="pacing-range" className="text-[#9da4b6]">
                Speaking Speed
              </label>
              <span className="font-mono tabular-nums text-[#e09f3e]">{speed.toFixed(2)}x</span>
            </div>
            <input
              id="pacing-range"
              type="range"
              min={0.8}
              max={1.3}
              step={0.05}
              value={speed}
              onChange={(e) => onChangeSpeed(parseFloat(e.target.value))}
              className="studio-slider w-full mt-2"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#6f7689] mt-1">
              <span>0.8x Slow</span>
              <span>1.0x</span>
              <span>1.3x Fast</span>
            </div>
          </div>

          <div>
            <label htmlFor="pause-select" className="block text-xs text-[#9da4b6] mb-1.5">
              Beat / Paragraph Pause
            </label>
            <select
              id="pause-select"
              value={pauseMs}
              onChange={(e) => onChangePauseMs(Number(e.target.value))}
              className="w-full bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-3 py-2 text-xs text-[#eceef2] focus:outline-none cursor-pointer"
            >
              <option value={250}>0.25s — Viral Shorts Tight Cut</option>
              <option value={400}>0.4s — Crisp Shorts</option>
              <option value={700}>0.7s — Natural YouTube</option>
              <option value={1200}>1.2s — Dramatic Documentary</option>
            </select>
          </div>
        </div>

        {/* SEPARATE Optional Tone, Expression & Voice-Shift Instruction Panel */}
        <div
          className={`rounded-xl border p-4 transition-colors ${
            expressionOverrideEnabled
              ? "bg-[#e09f3e]/[0.06] border-[#e09f3e]/40"
              : "bg-[#090a0e] border-white/[0.08]"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sliders className="w-3.5 h-3.5 text-[#e09f3e]" />
                <span className="text-xs font-semibold text-[#f1f3f7]">
                  Optional Tone, Expression &amp; Voice-Shift Directions
                </span>
              </div>
              <p className="text-[11px] text-[#8d94a6] leading-relaxed">
                {expressionOverrideEnabled
                  ? "ON: নিচের ইমোশন বা স্টাইল বক্সে যে নির্দেশনা দেবেন শুধু সেই অনুযায়ী টোন/এক্সপ্রেশন পরিবর্তন হবে।"
                  : "OFF (Recommended): কোনো এক্সট্রা নির্দেশনা না দিলে পুরো স্ক্রিপ্টে ভয়েস ও টোন একদম স্থির থাকবে, কখনো বদলাবে না।"}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={expressionOverrideEnabled}
              onClick={() => onToggleExpressionOverride(!expressionOverrideEnabled)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                expressionOverrideEnabled
                  ? "bg-[#e09f3e] text-[#090a0e] border-[#e09f3e]"
                  : "bg-white/[0.06] text-[#cfd4df] border-white/[0.1] hover:bg-white/[0.11]"
              }`}
            >
              {expressionOverrideEnabled ? "Custom ON" : "Turn ON"}
            </button>
          </div>

          {expressionOverrideEnabled && (
            <div className="mt-4 pt-4 border-t border-white/[0.08] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="emotion-select" className="block text-xs text-[#9da4b6] mb-1.5">
                    Emotional Tone
                  </label>
                  <select
                    id="emotion-select"
                    value={emotion}
                    onChange={(e) => onChangeEmotion(e.target.value as EmotionOption)}
                    className="w-full bg-[#090a0e] border border-white/[0.1] focus:border-[#e09f3e]/60 rounded-xl px-3 py-2 text-xs text-[#eceef2] focus:outline-none cursor-pointer"
                  >
                    {EMOTION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="director-style-input" className="block text-xs text-[#9da4b6] mb-1.5">
                    Expression / Voice-Shift Instruction (কিভাবে বলবে বা কোথায় টোন বদলাবে)
                  </label>
                  <textarea
                    id="director-style-input"
                    rows={3}
                    value={stylePrompt}
                    onChange={(e) => onChangeStylePrompt(e.target.value)}
                    placeholder="e.g., Start calm, pause for suspense, then whisper softly at the end"
                    className="w-full bg-[#090a0e] border border-white/[0.1] focus:border-[#e09f3e]/60 rounded-xl px-3.5 py-2 text-xs text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none resize-y leading-relaxed"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#8d94a6] mb-1.5">
                  <Sparkles className="w-3 h-3 text-[#e09f3e]" />
                  <span>Quick Expression Ideas (ক্লিক করলেই বসবে):</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {QUICK_STYLE_SNIPPETS.map((snippet) => (
                    <button
                      key={snippet.label}
                      type="button"
                      onClick={() => onChangeStylePrompt(snippet.prompt)}
                      className="px-2.5 py-1 rounded-lg text-xs text-[#cfd4df] hover:text-white bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {snippet.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Primary Synthesize Action + Live Chunk Progress */}
      <div className="border-t border-white/[0.07] pt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#8d94a6]">
            {willChunk
              ? `${plannedBeats.length} ${shortsBeatMode ? "scene beats" : "chunks"} stitched on pinned ${selectedVoice.name}${broadcastMasteringEnabled ? " · Broadcast EQ" : ""}.`
              : `Ready as ${selectedVoice.name} · ${languageLock === "bn_bilingual" ? "বাংলা + English Quotes" : languageLock === "bn" ? "Strict বাংলা" : languageLock === "en" ? "English" : "Auto Language"}${broadcastMasteringEnabled ? " · Broadcast EQ" : ""}.`}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {isGenerating && (
              <button
                type="button"
                onClick={onCancelGeneration}
                className="px-4 py-2.5 rounded-xl text-xs font-medium text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGenerate}
              disabled={isGenerating || !script.trim()}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.08] disabled:text-white/30 text-[#090a0e] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing ({selectedVoice.name})...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Generate with {selectedVoice.name}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Multi-Chunk Progress Bar */}
        {isGenerating && progress && (
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-[#cfd4df] truncate pr-4">{progress.statusMessage}</span>
              <span className="text-[#e09f3e] shrink-0">
                {progress.currentChunk}/{progress.totalChunks} ({progressPct}%)
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/[0.07] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#e09f3e] transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${Math.max(0.06, progressPct / 100)})` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
