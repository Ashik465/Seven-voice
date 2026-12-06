import { useEffect, useRef, useState } from "react";
import {
  Upload,
  SlidersHorizontal,
  Plug,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Info,
  Play,
  BookmarkPlus,
  Sparkles,
  Youtube,
} from "lucide-react";
import { blobToBase64 } from "../lib/audioEngine";
import type { EmotionOption, VoiceId } from "../data/voices";

export interface StyleMatchResult {
  recommendedVoice: VoiceId;
  matchConfidenceSummary: string;
  pitchProfile: string;
  cadenceProfile: string;
  energyLevel: string;
  narrativeStyle: string;
  generatedStylePrompt: string;
  recommendedEmotion: EmotionOption;
  recommendedSpeed: number;
  recommendedPauseMs: number;
}

interface StyleCloneTabProps {
  isGenerating: boolean;
  onApplyStyleMatch: (match: StyleMatchResult) => void;
  onQuickGenerateMatch: (payload: {
    text: string;
    match: StyleMatchResult;
    voiceLabel: string;
  }) => Promise<void>;
  onSaveMatchedVoice: (payload: {
    name: string;
    sampleText: string;
    match: StyleMatchResult;
    openStudioAfter?: boolean;
  }) => void;
  onGoToTtsStudio: () => void;
  onClonedAudioReady: (wavBlob: Blob, scriptText: string) => Promise<void>;
  onError: (message: string) => void;
}

export function StyleCloneTab({
  isGenerating,
  onApplyStyleMatch,
  onQuickGenerateMatch,
  onSaveMatchedVoice,
  onGoToTtsStudio,
  onClonedAudioReady,
  onError,
}: StyleCloneTabProps) {
  const [subMode, setSubMode] = useState<"style" | "bridge">("style");

  // Mode A: Gemini Style Match state
  const [matchSource, setMatchSource] = useState<"audio" | "youtube">("audio");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [refFile, setRefFile] = useState<File | null>(null);
  const [refUrl, setRefUrl] = useState<string | null>(null);
  const [isMatching, setIsMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<StyleMatchResult | null>(null);
  const [quickTestText, setQuickTestText] = useState(
    "প্রকৃতির এই অদ্ভুত রহস্য আজও বিজ্ঞানীদের অবাক করে। চলুন, পুরো গল্পটি শুনে আসি।"
  );
  const [customVoiceName, setCustomVoiceName] = useState("");
  const [savedVoiceLabel, setSavedVoiceLabel] = useState<string | null>(null);
  const styleFileRef = useRef<HTMLInputElement | null>(null);

  // Mode B: External Open-Source Voice Clone Bridge state
  const [endpointUrl, setEndpointUrl] = useState(
    () => window.localStorage.getItem("voxgemini_clone_endpoint") || ""
  );
  const [bearerToken, setBearerToken] = useState("");
  const [payloadFormat, setPayloadFormat] = useState<"multipart" | "gradio">("multipart");
  const [bridgeRefFile, setBridgeRefFile] = useState<File | null>(null);
  const [bridgeText, setBridgeText] = useState(
    "In a quiet studio just before dawn, every subtle nuance of human cadence comes alive."
  );
  const [bridgeStatus, setBridgeStatus] = useState<string | null>(null);
  const [isTestingBridge, setIsTestingBridge] = useState(false);
  const [isCloning, setIsCloning] = useState(false);
  const bridgeFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (refUrl) URL.revokeObjectURL(refUrl);
    };
  }, [refUrl]);

  const handleStyleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      onError("Reference audio exceeds 25MB. Please upload a 10–30 second clip.");
      return;
    }
    if (refUrl) URL.revokeObjectURL(refUrl);
    setRefFile(file);
    setRefUrl(URL.createObjectURL(file));
    setMatchResult(null);
    setSavedVoiceLabel(null);
    const suggestedName = file.name
      .replace(/\.[^/.]+$/, "")
      .replace(/[_-]+/g, " ")
      .trim()
      .slice(0, 24);
    setCustomVoiceName(suggestedName || "My Voice");
    e.target.value = "";
  };

  const handleAnalyzeStyle = async () => {
    if (matchSource === "youtube") {
      if (!youtubeUrl.trim()) {
        onError("Paste a YouTube video link first.");
        return;
      }
    } else if (!refFile) {
      onError("Upload a 10–30 second reference voice clip first.");
      return;
    }

    setIsMatching(true);
    setSavedVoiceLabel(null);
    try {
      const payload =
        matchSource === "youtube"
          ? { youtubeUrl: youtubeUrl.trim() }
          : {
              audioBase64: await blobToBase64(refFile!),
              mimeType: refFile!.type || "audio/mpeg",
            };

      const response = await fetch("/api/style-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || `Style analysis failed (HTTP ${response.status})`);
      }
      setMatchResult(data as StyleMatchResult);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to analyze reference voice.");
    } finally {
      setIsMatching(false);
    }
  };

  const saveEndpointPref = (val: string) => {
    setEndpointUrl(val);
    try {
      window.localStorage.setItem("voxgemini_clone_endpoint", val);
    } catch {
      // ignore storage errors
    }
  };

  const handleTestBridge = async () => {
    const cleaned = endpointUrl.trim();
    if (!cleaned) {
      onError("Enter your self-hosted FastAPI or Gradio TTS endpoint URL first.");
      return;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(cleaned);
    } catch {
      onError("Please enter a valid http:// or https:// endpoint URL.");
      return;
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      onError("Endpoint URL must start with http:// or https://.");
      return;
    }

    setIsTestingBridge(true);
    setBridgeStatus(null);
    try {
      const headers: Record<string, string> = {};
      if (bearerToken.trim()) {
        headers.Authorization = bearerToken.trim().startsWith("Bearer ")
          ? bearerToken.trim()
          : `Bearer ${bearerToken.trim()}`;
      }
      const res = await fetch(parsedUrl.toString(), {
        method: "OPTIONS",
        headers,
      }).catch(() =>
        fetch(parsedUrl.toString(), {
          method: "GET",
          headers,
        })
      );
      setBridgeStatus(
        `Reachable (HTTP ${res.status}). Ready to send reference audio and script payloads.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Connection failed";
      onError(
        `Could not reach ${parsedUrl.origin}. Ensure your local/cloud cloning server is running and allows CORS (${msg}).`
      );
    } finally {
      setIsTestingBridge(false);
    }
  };

  const handleRunExternalClone = async () => {
    const cleaned = endpointUrl.trim();
    if (!cleaned) {
      onError("Configure your external open-source cloning API endpoint first.");
      return;
    }
    if (!bridgeRefFile) {
      onError("Upload a clean English reference voice clip for the external clone worker.");
      return;
    }
    if (!bridgeText.trim()) {
      onError("Enter the English text you want the external clone model to speak.");
      return;
    }

    setIsCloning(true);
    setBridgeStatus(null);
    try {
      const headers: Record<string, string> = {};
      if (bearerToken.trim()) {
        headers.Authorization = bearerToken.trim().startsWith("Bearer ")
          ? bearerToken.trim()
          : `Bearer ${bearerToken.trim()}`;
      }

      let response: Response;
      if (payloadFormat === "multipart") {
        const form = new FormData();
        form.append("text", bridgeText.trim());
        form.append("reference_audio", bridgeRefFile, bridgeRefFile.name);
        response = await fetch(cleaned, {
          method: "POST",
          headers,
          body: form,
        });
      } else {
        const b64 = await blobToBase64(bridgeRefFile);
        headers["Content-Type"] = "application/json";
        response = await fetch(cleaned, {
          method: "POST",
          headers,
          body: JSON.stringify({
            data: [
              bridgeText.trim(),
              {
                name: bridgeRefFile.name,
                data: `data:${bridgeRefFile.type || "audio/wav"};base64,${b64}`,
              },
            ],
          }),
        });
      }

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(
          `Clone endpoint returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 140)}` : ""}`
        );
      }

      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("audio/") || contentType.includes("application/octet-stream")) {
        const audioBlob = await response.blob();
        await onClonedAudioReady(audioBlob, bridgeText.trim());
        setBridgeStatus("Cloned audio received and loaded into the studio player.");
      } else {
        const json = await response.json();
        const candidateUrl =
          json?.audio_url ||
          json?.url ||
          json?.data?.[0]?.url ||
          (typeof json?.data?.[0] === "string" ? json.data[0] : null);
        const candidateB64 = json?.audio_base64 || json?.audio;

        if (candidateB64 && typeof candidateB64 === "string") {
          const rawB64 = candidateB64.includes(",") ? candidateB64.split(",")[1] : candidateB64;
          const binary = window.atob(rawB64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          await onClonedAudioReady(new Blob([bytes], { type: "audio/wav" }), bridgeText.trim());
          setBridgeStatus("Cloned audio decoded and loaded into the studio player.");
        } else if (candidateUrl && typeof candidateUrl === "string") {
          const audioRes = await fetch(candidateUrl);
          const audioBlob = await audioRes.blob();
          await onClonedAudioReady(audioBlob, bridgeText.trim());
          setBridgeStatus("Cloned audio fetched and loaded into the studio player.");
        } else {
          throw new Error(
            "Endpoint succeeded, but no audio blob, base64 audio, or audio URL was found in the response."
          );
        }
      }
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : "External clone request failed. Verify endpoint URL and CORS headers."
      );
    } finally {
      setIsCloning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Transparent Capability Note */}
      <div className="bg-white/[0.025] border border-white/[0.08] rounded-xl px-4 py-3 flex items-start gap-3 text-xs leading-relaxed text-[#b5bccb]">
        <Info className="w-4 h-4 text-[#e09f3e] shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-[#f1f3f7]">Transparent Architecture: </span>
          Gemini TTS synthesizes speech using built-in studio voices and does not clone arbitrary speaker identities directly.
          Use <strong className="text-[#eceef2]">Mode A</strong> to acoustically match any reference clip to the closest Gemini voice and director prompt,
          or connect your own open-source cloning server in <strong className="text-[#eceef2]">Mode B</strong>.
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex items-center p-1 bg-[#090a0e] border border-white/[0.08] rounded-xl">
        <button
          type="button"
          onClick={() => setSubMode("style")}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subMode === "style"
              ? "bg-white/[0.11] text-white"
              : "text-[#8d94a6] hover:text-white"
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Mode A · Gemini Style Match</span>
        </button>
        <button
          type="button"
          onClick={() => setSubMode("bridge")}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subMode === "bridge"
              ? "bg-white/[0.11] text-white"
              : "text-[#8d94a6] hover:text-white"
          }`}
        >
          <Plug className="w-3.5 h-3.5" />
          <span>Mode B · External Clone Bridge</span>
        </button>
      </div>

      {subMode === "style" ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#f1f3f7]">
                Reference Voice Style Analyzer
              </h3>
              <p className="text-xs text-[#8d94a6] mt-1">
                Upload a 10–30 second clip or paste a YouTube video link. Gemini listens to pitch, warmth, cadence &amp; emotion to configure the closest voice.
              </p>
            </div>
            <div className="inline-flex items-center p-0.5 bg-[#090a0e] border border-white/[0.08] rounded-lg">
              <button
                type="button"
                onClick={() => setMatchSource("audio")}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  matchSource === "audio" ? "bg-white/[0.11] text-white" : "text-[#8d94a6] hover:text-white"
                }`}
              >
                <Upload className="w-3 h-3" />
                <span>Audio File</span>
              </button>
              <button
                type="button"
                onClick={() => setMatchSource("youtube")}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  matchSource === "youtube" ? "bg-white/[0.11] text-white" : "text-[#8d94a6] hover:text-white"
                }`}
              >
                <Youtube className="w-3 h-3 text-red-400" />
                <span>YouTube Link</span>
              </button>
            </div>
          </div>

          {matchSource === "audio" ? (
            <>
              <button
                type="button"
                onClick={() => styleFileRef.current?.click()}
                className="w-full bg-[#090a0e] border border-dashed border-white/[0.14] hover:border-[#e09f3e]/60 rounded-xl p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors cursor-pointer"
              >
                <input
                  ref={styleFileRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleStyleFileChange}
                  className="hidden"
                />
                <Upload className="w-5 h-5 text-[#e09f3e]" />
                <p className="text-sm font-medium text-[#eceef2]">
                  {refFile ? refFile.name : "Select 10–30s reference voice sample"}
                </p>
                <p className="text-xs text-[#8d94a6]">
                  {refFile
                    ? `${Math.round(refFile.size / 1024)} KB · click to replace`
                    : "WAV, MP3, M4A, OGG · clean speech without heavy background music"}
                </p>
              </button>

              {refUrl && <audio controls src={refUrl} className="w-full h-10" />}
            </>
          ) : (
            <div className="bg-[#090a0e] border border-white/[0.1] rounded-xl p-4 space-y-2.5">
              <label htmlFor="yt-style-url" className="block text-xs font-medium text-[#cfd4df]">
                YouTube Video URL (ভিডিওর মূল ন্যারেটরের ভয়েস শুনে স্টাইল ম্যাচ করবে)
              </label>
              <input
                id="yt-style-url"
                type="url"
                value={youtubeUrl}
                onChange={(e) => {
                  setYoutubeUrl(e.target.value);
                  setMatchResult(null);
                  setSavedVoiceLabel(null);
                }}
                placeholder="https://youtu.be/... বা https://www.youtube.com/watch?v=..."
                className="w-full bg-[#0e1017] border border-white/[0.1] focus:border-[#e09f3e]/60 rounded-xl px-3.5 py-2.5 text-xs font-mono text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none"
              />
              <p className="text-[11px] text-[#7e8599]">
                Note: Gemini ভিডিওটির ভয়েস শুনে সবচেয়ে কাছাকাছি টোন, পিচ ও ডিরেক্টর প্রম্পট সেট করে দেয় (হুবহু মানুষের কণ্ঠস্বর ক্লোন হয় না)।
              </p>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAnalyzeStyle}
              disabled={
                isMatching || (matchSource === "youtube" ? !youtubeUrl.trim() : !refFile)
              }
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.08] disabled:text-white/30 text-[#090a0e] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {isMatching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing {matchSource === "youtube" ? "YouTube voice..." : "acoustic profile..."}</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Analyze & Match Voice Style</span>
                </>
              )}
            </button>
          </div>

          {matchResult && (
            <div className="border-t border-white/[0.08] pt-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="text-xs text-[#8d94a6]">Closest Gemini Voice</span>
                  <h4 className="text-lg font-display font-semibold text-[#e09f3e]">
                    {matchResult.recommendedVoice}
                  </h4>
                </div>
                <div className="text-xs text-[#9da4b6] font-mono tabular-nums">
                  {matchResult.recommendedEmotion} · {matchResult.recommendedSpeed.toFixed(2)}x ·{" "}
                  {(matchResult.recommendedPauseMs / 1000).toFixed(1)}s pause
                </div>
              </div>

              <p className="text-xs text-[#cfd4df] leading-relaxed">
                {matchResult.matchConfidenceSummary}
              </p>

              {/* Unboxed Acoustic Breakdown Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 pt-1 text-xs border-t border-white/[0.06] pt-4">
                <div>
                  <span className="text-[#7e8599]">Pitch Register</span>
                  <p className="text-[#eceef2] mt-0.5">{matchResult.pitchProfile}</p>
                </div>
                <div>
                  <span className="text-[#7e8599]">Cadence & Pauses</span>
                  <p className="text-[#eceef2] mt-0.5">{matchResult.cadenceProfile}</p>
                </div>
                <div>
                  <span className="text-[#7e8599]">Vocal Energy</span>
                  <p className="text-[#eceef2] mt-0.5">{matchResult.energyLevel}</p>
                </div>
                <div>
                  <span className="text-[#7e8599]">Narrative Archetype</span>
                  <p className="text-[#eceef2] mt-0.5">{matchResult.narrativeStyle}</p>
                </div>
              </div>

              <div className="bg-[#090a0e] border border-white/[0.08] rounded-xl p-3.5">
                <div className="text-xs text-[#8d94a6] mb-1">Generated Director Style Prompt</div>
                <p className="text-sm text-[#f1f3f7] leading-relaxed">
                  {matchResult.generatedStylePrompt}
                </p>
              </div>

              {/* 1-Click Quick Test Text-to-Speech Box */}
              <div className="bg-[#090a0e] border border-[#e09f3e]/35 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#e09f3e]" />
                    <h4 className="text-xs font-semibold text-white">
                      1-Click Test Voiceover (এই ভয়েসে এখনই চেক করুন)
                    </h4>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setQuickTestText(
                          "প্রকৃতির এই অদ্ভুত রহস্য আজও বিজ্ঞানীদের অবাক করে। চলুন, পুরো গল্পটি শুনে আসি।"
                        )
                      }
                      className="text-[#cfd4df] hover:text-[#e09f3e] cursor-pointer"
                    >
                      বাংলা টেস্ট
                    </button>
                    <span className="text-[#5e6578]" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() =>
                        setQuickTestText(
                          "Deep beneath the quiet ocean surface, mysteries older than human history still wait to be discovered."
                        )
                      }
                      className="text-[#cfd4df] hover:text-[#e09f3e] cursor-pointer"
                    >
                      English Test
                    </button>
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={quickTestText}
                  onChange={(e) => setQuickTestText(e.target.value)}
                  placeholder="এখানে বাংলা বা English লাইন লিখে 1-Click Generate চাপুন..."
                  className="w-full bg-[#0e1017] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-3.5 py-2.5 text-sm text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none resize-y"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#8d94a6]">
                    Voice: <strong className="text-[#eceef2]">{customVoiceName.trim() || matchResult.recommendedVoice}</strong> (via {matchResult.recommendedVoice}) · নিচের প্লেয়ারে সরাসরি প্লে হবে
                  </span>
                  <button
                    type="button"
                    disabled={isGenerating || !quickTestText.trim()}
                    onClick={() =>
                      onQuickGenerateMatch({
                        text: quickTestText,
                        match: matchResult,
                        voiceLabel:
                          customVoiceName.trim() || `${matchResult.recommendedVoice} (Match)`,
                      })
                    }
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.08] disabled:text-white/30 text-[#090a0e] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Generating...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>1-Click Generate Audio</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Save Permanently to TTS Studio with Custom Name */}
              <div className="bg-white/[0.025] border border-white/[0.09] rounded-xl p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-semibold text-white">
                    ভয়েসটি পছন্দ হলে নাম দিয়ে TTS Studio-তে স্থায়ীভাবে সেভ করুন
                  </h4>
                  <p className="text-[11px] text-[#8d94a6] mt-0.5">
                    সেভ করলে আপনার TTS Studio ও Voice Library-তে এই নামে ফিক্সড ভয়েস হিসেবে যোগ হয়ে যাবে।
                  </p>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    type="text"
                    value={customVoiceName}
                    onChange={(e) => {
                      setCustomVoiceName(e.target.value);
                      setSavedVoiceLabel(null);
                    }}
                    placeholder="ভয়েসের নাম লিখুন (যেমন: Tahmid, My Narrator)"
                    className="flex-1 min-w-[180px] bg-[#090a0e] border border-white/[0.1] focus:border-[#e09f3e]/60 rounded-xl px-3.5 py-2 text-xs text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!customVoiceName.trim()}
                    onClick={() => {
                      const clean = customVoiceName.trim();
                      if (!clean) return;
                      onSaveMatchedVoice({
                        name: clean,
                        sampleText: quickTestText,
                        match: matchResult,
                        openStudioAfter: false,
                      });
                      setSavedVoiceLabel(clean);
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/[0.09] hover:bg-white/[0.15] disabled:opacity-40 border border-white/[0.1] text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#e09f3e]" />
                    <span>Save to Studio</span>
                  </button>
                  <button
                    type="button"
                    disabled={!customVoiceName.trim()}
                    onClick={() => {
                      const clean = customVoiceName.trim();
                      if (!clean) return;
                      onSaveMatchedVoice({
                        name: clean,
                        sampleText: quickTestText,
                        match: matchResult,
                        openStudioAfter: true,
                      });
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:opacity-40 text-[#090a0e] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span>Save &amp; Open Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {savedVoiceLabel && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-300 pt-1">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        &quot;{savedVoiceLabel}&quot; স্থায়ীভাবে TTS Studio-তে সেভ হয়েছে!
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={onGoToTtsStudio}
                      className="text-[#e09f3e] hover:underline font-medium cursor-pointer"
                    >
                      এখনই TTS Studio-তে যান →
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-[#f1f3f7]">
              External Open-Source Voice Clone Hook
            </h3>
            <p className="text-xs text-[#8d94a6] mt-1">
              Plug in a self-hosted Chatterbox TTS, F5-TTS, or XTTS FastAPI/Gradio endpoint to run genuine zero-shot English voice cloning directly from this studio.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="clone-endpoint" className="block text-xs text-[#9da4b6] mb-1.5">
                Endpoint URL (FastAPI / Gradio)
              </label>
              <div className="flex gap-2">
                <input
                  id="clone-endpoint"
                  type="url"
                  value={endpointUrl}
                  onChange={(e) => saveEndpointPref(e.target.value)}
                  placeholder="https://your-chatterbox-host.example/api/tts or http://localhost:7860/api/predict"
                  className="flex-1 bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-3.5 py-2 text-xs font-mono text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleTestBridge}
                  disabled={isTestingBridge || !endpointUrl.trim()}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.11] disabled:opacity-40 border border-white/[0.08] text-[#eceef2] whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  {isTestingBridge ? "Testing..." : "Test Connection"}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="clone-format" className="block text-xs text-[#9da4b6] mb-1.5">
                Request Payload Mode
              </label>
              <select
                id="clone-format"
                value={payloadFormat}
                onChange={(e) => setPayloadFormat(e.target.value as "multipart" | "gradio")}
                className="w-full bg-[#090a0e] border border-white/[0.09] rounded-xl px-3 py-2 text-xs text-[#eceef2] focus:outline-none cursor-pointer"
              >
                <option value="multipart">FastAPI Multipart (text + reference_audio)</option>
                <option value="gradio">Gradio JSON (/api/predict data array)</option>
              </select>
            </div>

            <div>
              <label htmlFor="clone-token" className="block text-xs text-[#9da4b6] mb-1.5">
                Bearer Token (optional)
              </label>
              <input
                id="clone-token"
                type="password"
                value={bearerToken}
                onChange={(e) => setBearerToken(e.target.value)}
                placeholder="Optional auth header token"
                className="w-full bg-[#090a0e] border border-white/[0.09] rounded-xl px-3.5 py-2 text-xs font-mono text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-white/[0.07] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#9da4b6]">Reference Voice Audio (5–20s clean WAV/MP3)</span>
              <button
                type="button"
                onClick={() => bridgeFileRef.current?.click()}
                className="text-xs font-medium text-[#e09f3e] hover:underline cursor-pointer"
              >
                {bridgeRefFile ? "Change file" : "Choose reference file"}
              </button>
              <input
                ref={bridgeFileRef}
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setBridgeRefFile(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </div>
            <div className="text-xs font-mono text-[#cfd4df] bg-[#090a0e] border border-white/[0.08] rounded-xl px-3.5 py-2.5">
              {bridgeRefFile
                ? `${bridgeRefFile.name} (${Math.round(bridgeRefFile.size / 1024)} KB)`
                : "No reference voice file selected yet"}
            </div>

            <div>
              <label htmlFor="bridge-script" className="block text-xs text-[#9da4b6] mb-1.5">
                Target English Script
              </label>
              <textarea
                id="bridge-script"
                rows={4}
                value={bridgeText}
                onChange={(e) => setBridgeText(e.target.value)}
                placeholder="Enter English narration text to synthesize with the cloned voice..."
                className="w-full bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-3.5 py-2.5 text-sm text-[#f2f4f8] placeholder-[#5e6578] focus:outline-none resize-y"
              />
            </div>
          </div>

          {bridgeStatus && (
            <div className="flex items-center gap-2 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{bridgeStatus}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleRunExternalClone}
              disabled={isCloning || !endpointUrl.trim() || !bridgeRefFile || !bridgeText.trim()}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.08] disabled:text-white/30 text-[#090a0e] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {isCloning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Running external clone...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Synthesize Cloned Voice</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
