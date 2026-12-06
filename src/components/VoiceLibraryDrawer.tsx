import { useEffect, useRef, useState } from "react";
import {
  Search,
  Play,
  Square,
  Download,
  Trash2,
  CornerUpLeft,
  Check,
  Clock,
  Users,
  Loader2,
  Volume2,
  SlidersHorizontal,
  BookmarkPlus,
  BookmarkCheck,
  X,
} from "lucide-react";
import { STUDIO_VOICES, type VoiceProfile } from "../data/voices";
import type { VoiceoverRecord } from "../lib/historyDb";
import { hasBeatTags } from "../lib/shortsBeats";
import {
  exportMp3WithFallback,
  formatDuration,
  triggerBlobDownload,
  triggerUrlDownload,
  type PreparedAudioDownload,
} from "../lib/audioEngine";
import {
  fetchAllCachedPreviewIds,
  getOrFetchVoicePreview,
  subscribePreviewCache,
} from "../lib/previewCacheDb";

function findMatchingCustomVoice(
  item: VoiceoverRecord,
  customVoices: VoiceProfile[]
): VoiceProfile | undefined {
  if (customVoices.length === 0) return undefined;
  const allProfiles = [...customVoices, ...STUDIO_VOICES];
  const baseProfile =
    (item.voiceProfileId && allProfiles.find((v) => v.id === item.voiceProfileId)) ||
    allProfiles.find(
      (v) =>
        v.id.toLowerCase() === String(item.voiceId).toLowerCase() ||
        v.name.toLowerCase() === String(item.voiceId).toLowerCase()
    ) ||
    (item.baseVoiceId && allProfiles.find((v) => v.id === item.baseVoiceId));

  const expectedBaseVoice = item.baseVoiceId || baseProfile?.baseVoiceId;
  const expectedLang = item.languageLock ?? baseProfile?.defaultLanguageLock;
  const expectedSpeed = item.speed ?? baseProfile?.defaultSpeed;
  const expectedPause = item.pauseMs ?? baseProfile?.defaultPauseMs ?? 700;
  const expectedEmotion = item.emotion ?? baseProfile?.defaultEmotion ?? "Natural";
  const expectedShorts =
    typeof item.shortsBeatMode === "boolean"
      ? item.shortsBeatMode
      : hasBeatTags(item.script);

  const basePersonaStyle = item.voicePersonaStyle || baseProfile?.lockedStylePrompt || "";
  const overrideText = item.stylePrompt?.trim() || "";
  const expectedLockedStyle =
    item.expressionOverrideEnabled && overrideText && overrideText !== basePersonaStyle
      ? `${basePersonaStyle}. Expression direction: ${overrideText}`
      : overrideText || basePersonaStyle;

  return customVoices.find((v) => {
    // Legacy record without full settings snapshot: match by profile id or speaker name
    if (
      item.speed === undefined &&
      item.languageLock === undefined &&
      item.shortsBeatMode === undefined
    ) {
      return (
        v.id === item.voiceProfileId ||
        v.name.toLowerCase() === String(item.voiceId).toLowerCase()
      );
    }

    if (expectedBaseVoice && v.baseVoiceId !== expectedBaseVoice) return false;
    if (expectedLang && v.defaultLanguageLock !== expectedLang) return false;
    if (
      typeof expectedSpeed === "number" &&
      Math.abs(v.defaultSpeed - expectedSpeed) > 0.015
    ) {
      return false;
    }
    if ((v.defaultPauseMs ?? 700) !== expectedPause) return false;
    if ((v.defaultEmotion ?? "Natural") !== expectedEmotion) return false;
    if (Boolean(v.defaultShortsBeatMode) !== expectedShorts) return false;
    if (
      typeof item.broadcastMasteringEnabled === "boolean" &&
      typeof v.defaultBroadcastMastering === "boolean" &&
      v.defaultBroadcastMastering !== item.broadcastMasteringEnabled
    ) {
      return false;
    }
    if (item.ttsModel && v.defaultTtsModel && v.defaultTtsModel !== item.ttsModel) {
      return false;
    }
    if (expectedLockedStyle && v.lockedStylePrompt !== expectedLockedStyle) return false;
    return true;
  });
}

interface VoiceLibraryDrawerProps {
  selectedVoiceId: string;
  customVoices: VoiceProfile[];
  history: VoiceoverRecord[];
  activeTrackId: string | null;
  onSelectVoice: (voiceId: string) => void;
  onDeleteCustomVoice: (voiceId: string) => void;
  onPlayHistory: (record: VoiceoverRecord) => void;
  onApplyHistoryStyle: (record: VoiceoverRecord) => void;
  onSaveHistoryStyle: (record: VoiceoverRecord, name: string) => void;
  onLoadHistoryScript: (record: VoiceoverRecord) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onError?: (message: string) => void;
}

export function VoiceLibraryDrawer({
  selectedVoiceId,
  customVoices,
  history,
  activeTrackId,
  onSelectVoice,
  onDeleteCustomVoice,
  onPlayHistory,
  onApplyHistoryStyle,
  onSaveHistoryStyle,
  onLoadHistoryScript,
  onDeleteHistory,
  onClearHistory,
  onError,
}: VoiceLibraryDrawerProps) {
  const [panel, setPanel] = useState<"voices" | "history">("voices");
  const [query, setQuery] = useState("");
  const [historyQuery, setHistoryQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"All" | "Saved" | "Bangla" | "Core">("All");
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [playingRefId, setPlayingRefId] = useState<string | null>(null);
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [savedPreviewIds, setSavedPreviewIds] = useState<Set<string>>(() => new Set());
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [saveStyleName, setSaveStyleName] = useState("");
  const [historyNotice, setHistoryNotice] = useState<{
    type: "ready" | "error";
    text: string;
    href?: string;
    filename?: string;
  } | null>(null);
  const refAudioRef = useRef<HTMLAudioElement | null>(null);
  const preparedMapRef = useRef<Map<string, PreparedAudioDownload>>(new Map());

  useEffect(() => {
    let active = true;
    const refreshSavedIds = () => {
      fetchAllCachedPreviewIds().then((ids) => {
        if (active) setSavedPreviewIds(ids);
      });
    };
    refreshSavedIds();
    const unsub = subscribePreviewCache(refreshSavedIds);
    return () => {
      active = false;
      unsub();
      for (const entry of preparedMapRef.current.values()) {
        URL.revokeObjectURL(entry.blobUrl);
      }
      preparedMapRef.current.clear();
      if (refAudioRef.current) {
        refAudioRef.current.pause();
      }
    };
  }, []);

  const allVoices = [...customVoices, ...STUDIO_VOICES];

  const filteredVoices = allVoices.filter((v) => {
    if (categoryFilter === "Saved" && v.category !== "Saved Custom") return false;
    if (categoryFilter === "Bangla" && v.category !== "Bangla YouTube") return false;
    if (categoryFilter === "Core" && v.category !== "Gemini Core") return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      v.name.toLowerCase().includes(q) ||
      v.subtitle.toLowerCase().includes(q) ||
      v.tone.toLowerCase().includes(q) ||
      v.bestFor.toLowerCase().includes(q) ||
      v.register.toLowerCase().includes(q)
    );
  });

  const handleToggleRefClip = (
    e: React.MouseEvent,
    voiceId: string,
    url: string
  ) => {
    e.stopPropagation();
    setPlayingPreviewId(null);
    if (playingRefId === voiceId && refAudioRef.current) {
      refAudioRef.current.pause();
      setPlayingRefId(null);
      return;
    }
    const audio = refAudioRef.current || new Audio();
    refAudioRef.current = audio;
    audio.src = url;
    audio.onended = () => setPlayingRefId(null);
    audio.onerror = () => setPlayingRefId(null);
    audio.play().then(() => setPlayingRefId(voiceId)).catch(() => setPlayingRefId(null));
  };

  const handleToggleVoiceSample = async (
    e: React.MouseEvent,
    voice: VoiceProfile
  ) => {
    e.stopPropagation();
    setPlayingRefId(null);

    if (playingPreviewId === voice.id && refAudioRef.current) {
      refAudioRef.current.pause();
      setPlayingPreviewId(null);
      return;
    }

    if (loadingPreviewId) return;

    if (refAudioRef.current) {
      refAudioRef.current.pause();
      setPlayingPreviewId(null);
    }

    setLoadingPreviewId(voice.id);
    try {
      const { url } = await getOrFetchVoicePreview(voice);
      const audio = refAudioRef.current || new Audio();
      refAudioRef.current = audio;
      audio.src = url;
      audio.onended = () => setPlayingPreviewId(null);
      audio.onerror = () => setPlayingPreviewId(null);
      await audio.play();
      setPlayingPreviewId(voice.id);
    } catch (err) {
      onError?.(
        err instanceof Error ? err.message : "Failed to play voice sample."
      );
      setPlayingPreviewId(null);
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const getValidWavBlob = (rec: VoiceoverRecord): Blob | null => {
    if (rec.wavBlob instanceof Blob && rec.wavBlob.size >= 44) {
      return rec.wavBlob.type === "audio/wav"
        ? rec.wavBlob
        : new Blob([rec.wavBlob], { type: "audio/wav" });
    }
    if (rec.wavBlob) {
      const coerced = new Blob([rec.wavBlob as BlobPart], { type: "audio/wav" });
      if (coerced.size >= 44) return coerced;
    }
    return null;
  };

  const handleDownloadWav = (rec: VoiceoverRecord) => {
    setHistoryNotice(null);
    const wavBlob = getValidWavBlob(rec);
    if (!wavBlob) {
      const msg = "এই হিস্টোরি ফাইলের অডিও ডেটা পাওয়া যায়নি।";
      setHistoryNotice({ type: "error", text: msg });
      onError?.(msg);
      return;
    }
    const safeName =
      String(rec.voiceId).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") ||
      "voice";
    const filename = `voxgemini-${safeName}-${rec.id.slice(0, 6)}.wav`;
    const blobUrl = triggerBlobDownload(wavBlob, filename);
    setHistoryNotice({
      type: "ready",
      text: `${rec.title.slice(0, 28)} — WAV ডাউনলোড শুরু না হলে Save বাটনে ক্লিক করুন`,
      href: blobUrl,
      filename,
    });
  };

  const handleDownloadMp3 = async (rec: VoiceoverRecord) => {
    if (exportingId) return;
    setHistoryNotice(null);

    const safeName =
      String(rec.voiceId).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") ||
      "voice";
    const filename = `voxgemini-${safeName}-${rec.id.slice(0, 6)}.mp3`;

    const cached = preparedMapRef.current.get(rec.id);
    if (cached) {
      const targetUrl = cached.blobUrl;
      triggerUrlDownload(targetUrl, cached.filename);
      setHistoryNotice({
        type: "ready",
        text: `${rec.title.slice(0, 28)} — MP3 ready`,
        href: targetUrl,
        filename: cached.filename,
      });
      return;
    }

    const wavBlob = getValidWavBlob(rec);
    if (!wavBlob) {
      const msg = "এই হিস্টোরি ফাইলের অডিও ডেটা পাওয়া যায়নি বা অসম্পূর্ণ।";
      setHistoryNotice({ type: "error", text: msg });
      onError?.(msg);
      return;
    }

    setExportingId(rec.id);
    try {
      const result = await exportMp3WithFallback(wavBlob, filename);
      preparedMapRef.current.set(rec.id, result);
      const targetUrl = result.blobUrl;
      triggerUrlDownload(targetUrl, result.filename);
      setHistoryNotice({
        type: "ready",
        text: `${rec.title.slice(0, 28)} — MP3 ready (ডাউনলোড না হলে পাশে ক্লিক করুন)`,
        href: targetUrl,
        filename: result.filename,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to encode MP3 file.";
      setHistoryNotice({ type: "error", text: msg });
      onError?.(msg);
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div className="bg-[#0e1017]/95 border border-white/[0.08] rounded-2xl flex flex-col overflow-hidden">
      {/* Compact Segmented Header */}
      <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between gap-2">
        <div className="inline-flex items-center p-0.5 bg-[#090a0e] border border-white/[0.07] rounded-lg">
          <button
            type="button"
            onClick={() => setPanel("voices")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              panel === "voices" ? "bg-white/[0.11] text-white" : "text-[#8d94a6] hover:text-white"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Voices ({allVoices.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setPanel("history")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              panel === "history" ? "bg-white/[0.11] text-white" : "text-[#8d94a6] hover:text-white"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>History ({history.length})</span>
          </button>
        </div>

        {panel === "voices" ? (
          <div className="flex items-center gap-1 text-xs">
            {(["All", "Saved", "Bangla", "Core"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  categoryFilter === cat
                    ? "text-[#e09f3e] bg-[#e09f3e]/10 font-medium"
                    : "text-[#7e8599] hover:text-[#cfd4df]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        ) : (
          history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs text-[#8d94a6] hover:text-red-400 transition-colors cursor-pointer"
            >
              Clear all
            </button>
          )
        )}
      </div>

      {/* Voices List */}
      {panel === "voices" ? (
        <div className="p-3 space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6f7689] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Subhajit, Ashwat, Bangla, suspense..."
              className="w-full bg-[#090a0e] border border-white/[0.08] focus:border-[#e09f3e]/60 rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#f1f3f7] placeholder-[#5e6578] focus:outline-none"
            />
          </div>

          <div className="max-h-[260px] overflow-y-auto divide-y divide-white/[0.05] pr-1">
            {filteredVoices.map((voice) => {
              const isSelected = voice.id === selectedVoiceId;
              const isPlayingRef = playingRefId === voice.id;
              const isPlayingPreview = playingPreviewId === voice.id;
              const isLoadingPreview = loadingPreviewId === voice.id;
              const isSavedPreview = savedPreviewIds.has(voice.id);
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
                  className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors flex items-center justify-between gap-2.5 cursor-pointer ${
                    isSelected
                      ? "bg-[#e09f3e]/12 text-white"
                      : "hover:bg-white/[0.04] text-[#cfd4df]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: voice.accentColor }}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold text-[#f1f3f7]">{voice.name}</span>
                      <span className="text-[11px] text-[#8d94a6]">
                        {voice.gender} · {voice.register}
                      </span>
                      {voice.id !== voice.baseVoiceId && (
                        <span className="text-[10px] font-mono text-[#e09f3e]">
                          via {voice.baseVoiceId}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#8d94a6] truncate mt-0.5 pl-3.5">
                      {voice.subtitle} — {voice.bestFor}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {voice.referenceAudioUrl && (
                      <button
                        type="button"
                        onClick={(e) => handleToggleRefClip(e, voice.id, voice.referenceAudioUrl!)}
                        title={`Play saved ${voice.name} reference MP3 (0 quota)`}
                        className={`px-2 py-1 rounded-md text-[10px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
                          isPlayingRef
                            ? "bg-[#e09f3e] text-[#090a0e] font-semibold"
                            : "bg-white/[0.07] hover:bg-white/[0.15] text-[#eceef2]"
                        }`}
                      >
                        {isPlayingRef ? (
                          <Square className="w-2.5 h-2.5 fill-current" />
                        ) : (
                          <Volume2 className="w-2.5 h-2.5 text-[#e09f3e]" />
                        )}
                        <span>REF</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => handleToggleVoiceSample(e, voice)}
                      disabled={Boolean(loadingPreviewId && loadingPreviewId !== voice.id)}
                      title={
                        isSavedPreview
                          ? `Play saved ${voice.name} sample (instant, no regeneration)`
                          : `Generate & permanently save ${voice.name} sample`
                      }
                      aria-label={`Play ${voice.name} sample`}
                      className={`px-2 py-1 rounded-md text-[10px] font-medium flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40 ${
                        isPlayingPreview
                          ? "bg-[#e09f3e] text-[#090a0e]"
                          : "bg-white/[0.08] hover:bg-[#e09f3e] text-[#eceef2] hover:text-[#090a0e]"
                      }`}
                    >
                      {isLoadingPreview ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : isPlayingPreview ? (
                        <Square className="w-2.5 h-2.5 fill-current" />
                      ) : (
                        <Play className="w-2.5 h-2.5 fill-current" />
                      )}
                      <span>{isPlayingPreview ? "Stop" : "Play"}</span>
                      {isSavedPreview && !isPlayingPreview && !isLoadingPreview && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                          title="Saved locally"
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {voice.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustomVoice(voice.id);
                        }}
                        title={`Delete saved voice ${voice.name}`}
                        className="p-1 text-[#7e8599] hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isSelected && <Check className="w-4 h-4 text-[#e09f3e] shrink-0" />}
                  </div>
                </div>
              );
            })}
            {filteredVoices.length === 0 && (
              <div className="py-6 text-center text-xs text-[#6f7689]">
                No voices match &quot;{query}&quot;.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Local IndexedDB History List */
        <div className="p-3 space-y-2">
          {historyNotice && (
            <div
              className={`rounded-lg px-3 py-2 border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                historyNotice.type === "error"
                  ? "bg-red-500/10 border-red-500/35 text-red-200"
                  : "bg-[#e09f3e]/10 border-[#e09f3e]/35 text-[#f3e5c3]"
              }`}
            >
              <span className="truncate flex-1 min-w-[140px]">{historyNotice.text}</span>
              <div className="flex items-center gap-2 shrink-0">
                {historyNotice.href && (
                  <a
                    href={historyNotice.href}
                    download={historyNotice.filename || "voiceover.mp3"}
                    className="px-2.5 py-1 rounded bg-[#e09f3e] hover:bg-[#eab054] text-[#090a0e] font-semibold transition-colors whitespace-nowrap"
                  >
                    Save File
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryNotice(null)}
                  aria-label="Dismiss notice"
                  className="text-[#8d94a6] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {history.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-1">
              <p className="text-xs font-medium text-[#cfd4df]">No saved voiceovers yet</p>
              <p className="text-[11px] text-[#7e8599]">
                Generated voiceovers are saved locally so you can replay or export MP3/WAV anytime.
              </p>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6f7689] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search saved history by script or voice..."
                  className="w-full bg-[#090a0e] border border-white/[0.08] focus:border-[#e09f3e]/60 rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#f1f3f7] placeholder-[#5e6578] focus:outline-none"
                />
              </div>
              <div className="max-h-[360px] overflow-y-auto divide-y divide-white/[0.06] pr-1">
                {history
                  .filter((item) => {
                    if (!historyQuery.trim()) return true;
                    const q = historyQuery.toLowerCase();
                    return (
                      item.title.toLowerCase().includes(q) ||
                      item.script.toLowerCase().includes(q) ||
                      String(item.voiceId).toLowerCase().includes(q)
                    );
                  })
                  .map((item) => {
                const isCurrent = item.id === activeTrackId;
                const isExporting = exportingId === item.id;
                const isSavingThis = savingRowId === item.id;
                const matchedSaved =
                  item.source === "clone" && item.voiceId === "External Clone"
                    ? undefined
                    : findMatchingCustomVoice(item, customVoices);
                const canSaveStyle =
                  !(item.source === "clone" && item.voiceId === "External Clone");
                const timeStr = new Date(item.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                });

                const openInlineSave = () => {
                  const defaultLabel = item.shortsBeatMode
                    ? `${item.voiceId} Shorts`
                    : `${item.voiceId} Style`;
                  setSavingRowId(item.id);
                  setSaveStyleName(defaultLabel);
                };

                const confirmInlineSave = () => {
                  const trimmed = saveStyleName.trim();
                  if (!trimmed) return;
                  onSaveHistoryStyle(item, trimmed);
                  setSavingRowId(null);
                  setSaveStyleName("");
                };

                return (
                  <div
                    key={item.id}
                    className={`py-2.5 px-2 rounded-lg flex flex-col gap-2 transition-colors ${
                      isCurrent ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onPlayHistory(item)}
                          aria-label={`Play ${item.title}`}
                          className="w-8 h-8 rounded-lg bg-white/[0.07] hover:bg-[#e09f3e] text-[#eceef2] hover:text-[#090a0e] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </button>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#f1f3f7] truncate">{item.title}</p>
                          <div className="text-[11px] text-[#8d94a6] font-mono tabular-nums flex items-center gap-1.5">
                            <span className="text-[#e09f3e] truncate">{item.voiceId}</span>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{formatDuration(item.durationSec)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{timeStr}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onApplyHistoryStyle(item)}
                          title="Load this voice, speed, pause & style settings into TTS Studio (keeps your current script)"
                          className="px-2 py-1 rounded text-[10px] font-medium bg-white/[0.08] hover:bg-[#e09f3e] text-[#eceef2] hover:text-[#090a0e] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>Use Style</span>
                        </button>

                        {canSaveStyle &&
                          (matchedSaved ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectVoice(matchedSaved.id);
                                onApplyHistoryStyle(item);
                              }}
                              title={`Already saved as "${matchedSaved.name}" — click to load`}
                              className="px-2 py-1 rounded text-[10px] font-medium bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20 flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <BookmarkCheck className="w-3 h-3" />
                              <span>Saved</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                isSavingThis ? setSavingRowId(null) : openInlineSave()
                              }
                              title="Save all voice & style settings as a named custom preset"
                              className={`px-2 py-1 rounded text-[10px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isSavingThis
                                  ? "bg-[#e09f3e] text-[#090a0e]"
                                  : "bg-white/[0.06] hover:bg-white/[0.14] text-[#cfd4df] hover:text-white"
                              }`}
                            >
                              <BookmarkPlus className="w-3 h-3" />
                              <span>Save</span>
                            </button>
                          ))}

                        <button
                          type="button"
                          onClick={() => onLoadHistoryScript(item)}
                          title="Load both script and style back into editor"
                          className="p-1.5 text-[#8d94a6] hover:text-white transition-colors shrink-0 cursor-pointer"
                        >
                          <CornerUpLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadMp3(item)}
                          disabled={Boolean(exportingId)}
                          title="Download MP3"
                          className="px-2 py-1 rounded text-[10px] font-semibold bg-[#e09f3e]/15 hover:bg-[#e09f3e] text-[#e09f3e] hover:text-[#090a0e] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {isExporting ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          <span>MP3</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadWav(item)}
                          title="Download WAV"
                          className="px-1.5 py-1 rounded text-[10px] font-mono text-[#8d94a6] hover:text-white bg-white/[0.04] hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          WAV
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHistory(item.id)}
                          title="Delete from history"
                          className="p-1.5 text-[#8d94a6] hover:text-red-400 transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isSavingThis && (
                      <div className="flex items-center gap-1.5 pl-10 pr-1">
                        <input
                          type="text"
                          autoFocus
                          value={saveStyleName}
                          onChange={(e) => setSaveStyleName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              confirmInlineSave();
                            } else if (e.key === "Escape") {
                              setSavingRowId(null);
                            }
                          }}
                          placeholder="Name this voice style (e.g. Viral Bangla Shorts)..."
                          className="flex-1 min-w-0 bg-[#090a0e] border border-[#e09f3e]/40 focus:border-[#e09f3e] rounded-md px-2.5 py-1 text-xs text-[#f1f3f7] placeholder-[#5e6578] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={confirmInlineSave}
                          disabled={!saveStyleName.trim()}
                          className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#e09f3e] hover:bg-[#eab056] text-[#090a0e] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save Preset</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSavingRowId(null)}
                          aria-label="Cancel saving style"
                          className="p-1 text-[#8d94a6] hover:text-white shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
