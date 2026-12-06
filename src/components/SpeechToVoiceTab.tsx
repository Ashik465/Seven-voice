import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Square,
  Upload,
  Wand2,
  ArrowRight,
  Play,
  Loader2,
  Volume2,
} from "lucide-react";
import { blobToBase64, formatDuration } from "../lib/audioEngine";
import type { VoiceId, VoiceProfile } from "../data/voices";

export interface TranscriptionResult {
  transcript: string;
  language: string;
  detectedEmotion: string;
  detectedPacing: string;
  suggestedStylePrompt: string;
  recommendedVoice: VoiceId;
  recommendedSpeed: number;
}

interface SpeechToVoiceTabProps {
  selectedVoice: VoiceProfile;
  isRecording: boolean;
  isGenerating: boolean;
  onRecordingStateChange: (recording: boolean, analyser: AnalyserNode | null) => void;
  onError: (message: string) => void;
  onSendToEditor: (payload: {
    transcript: string;
    stylePrompt: string;
    voiceId: string;
    speed: number;
  }) => void;
  onRevoiceNow: (payload: {
    transcript: string;
    stylePrompt: string;
    voiceId: string;
    speed: number;
  }) => void;
}

export function SpeechToVoiceTab({
  selectedVoice,
  isRecording,
  isGenerating,
  onRecordingStateChange,
  onError,
  onSendToEditor,
  onRevoiceNow,
}: SpeechToVoiceTabProps) {
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [clipLabel, setClipLabel] = useState<string>("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState<TranscriptionResult | null>(null);
  const [editableTranscript, setEditableTranscript] = useState("");
  const [useRecommendedVoice, setUseRecommendedVoice] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (micCtxRef.current) {
        micCtxRef.current.close().catch(() => {});
      }
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  const setNewClip = (blob: Blob, label: string) => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    const url = URL.createObjectURL(blob);
    setAudioBlob(blob);
    setAudioPreviewUrl(url);
    setClipLabel(label);
    setResult(null);
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      onRecordingStateChange(false, null);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Connect live microphone stream to Web Audio AnalyserNode for real-time 3D stage reactivity
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      micCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || "audio/webm";
        const recorded = new Blob(chunksRef.current, { type: finalType });
        setNewClip(recorded, `Microphone recording (${formatDuration(recordSeconds)})`);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (micCtxRef.current) {
          micCtxRef.current.close().catch(() => {});
          micCtxRef.current = null;
        }
        onRecordingStateChange(false, null);
      };

      recorder.start(200);
      setRecordSeconds(0);
      onRecordingStateChange(true, analyser);

      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        setRecordSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);
    } catch (err) {
      onRecordingStateChange(false, null);
      const msg =
        err instanceof Error
          ? err.message
          : "Microphone access was denied or no microphone was detected.";
      onError(`Microphone unavailable: ${msg}`);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      onError("Audio file exceeds the 25MB limit. Please trim or compress the clip.");
      return;
    }
    const kb = Math.round(file.size / 1024);
    setNewClip(file, `${file.name} (${kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`})`);
    e.target.value = "";
  };

  const handleTranscribe = async () => {
    if (!audioBlob) {
      onError("Record a voice clip or upload an audio file first.");
      return;
    }
    setIsAnalyzing(true);
    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64,
          mimeType: audioBlob.type || "audio/webm",
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || `Transcription failed (HTTP ${response.status})`);
      }
      setResult(data as TranscriptionResult);
      setEditableTranscript(data.transcript || "");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to transcribe audio.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const chosenVoiceId: string =
    useRecommendedVoice && result ? result.recommendedVoice : selectedVoice.id;
  const chosenVoiceLabel =
    useRecommendedVoice && result ? result.recommendedVoice : selectedVoice.name;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-[#f1f3f7]">
          Speech-to-Voice Transcription & Re-Voicing
        </h2>
        <p className="text-xs text-[#8d94a6] mt-1 leading-relaxed">
          Record a rough Bangla or English take with your microphone or upload an existing audio clip.
          Gemini transcribes the speech, reads its emotional cadence, and prepares it for clean AI re-voicing.
        </p>
      </div>

      {/* Record / Upload Split */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Microphone Capture */}
        <div className="bg-[#090a0e] border border-white/[0.08] rounded-xl p-5 flex flex-col items-center justify-center text-center gap-3">
          <button
            type="button"
            onClick={toggleRecording}
            aria-label={isRecording ? "Stop recording" : "Start recording"}
            className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
              isRecording
                ? "bg-red-500/20 border-red-400 text-red-300"
                : "bg-white/[0.04] border-white/[0.12] text-[#eceef2] hover:border-[#e09f3e] hover:text-[#e09f3e]"
            }`}
          >
            {isRecording ? (
              <Square className="w-5 h-5 fill-current" />
            ) : (
              <Mic className="w-5 h-5" />
            )}
          </button>
          <div>
            <div className="text-sm font-mono tabular-nums font-medium text-[#f1f3f7]">
              {formatDuration(recordSeconds)}
            </div>
            <p className="text-xs text-[#8d94a6] mt-0.5">
              {isRecording ? "Recording live — click to finish" : "Click to record via microphone"}
            </p>
          </div>
        </div>

        {/* File Upload */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="bg-[#090a0e] border border-dashed border-white/[0.14] hover:border-[#e09f3e]/60 rounded-xl p-5 flex flex-col items-center justify-center text-center gap-2.5 transition-colors cursor-pointer"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <div className="w-11 h-11 rounded-xl bg-white/[0.04] flex items-center justify-center text-[#e09f3e]">
            <Upload className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-[#eceef2]">Upload audio clip</p>
            <p className="text-xs text-[#8d94a6] mt-0.5">WAV, MP3, M4A, OGG, WEBM · up to 25MB</p>
          </div>
        </button>
      </div>

      {/* Clip Preview + Transcribe Action */}
      {audioPreviewUrl && (
        <div className="border-t border-white/[0.07] pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#cfd4df] font-medium flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#e09f3e]" />
              {clipLabel}
            </span>
            <span className="text-[#6f7689]">Source clip ready</span>
          </div>
          <audio controls src={audioPreviewUrl} className="w-full h-10" />
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleTranscribe}
          disabled={!audioBlob || isAnalyzing || isRecording}
          className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.08] disabled:text-white/30 text-[#090a0e] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Transcribing & analyzing tone...</span>
            </>
          ) : (
            <>
              <Wand2 className="w-4 h-4" />
              <span>Transcribe & Detect Emotion</span>
            </>
          )}
        </button>
      </div>

      {/* Transcription & Detected Delivery Output */}
      {result && (
        <div className="border-t border-white/[0.08] pt-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#f1f3f7]">Detected Transcript & Delivery</h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9da4b6]">
              <span>{result.language}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#e09f3e]">{result.detectedEmotion}</span>
              <span aria-hidden="true">·</span>
              <span>{result.detectedPacing}</span>
            </div>
          </div>

          <textarea
            rows={5}
            value={editableTranscript}
            onChange={(e) => setEditableTranscript(e.target.value)}
            className="w-full bg-[#090a0e] border border-white/[0.09] focus:border-[#e09f3e]/60 rounded-xl px-4 py-3 text-sm leading-relaxed text-[#f2f4f8] focus:outline-none resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#8d94a6]">
            <div>
              Suggested direction:{" "}
              <span className="text-[#cfd4df]">{result.suggestedStylePrompt}</span>
            </div>
            <label className="flex items-center gap-2 text-[#cfd4df] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useRecommendedVoice}
                onChange={(e) => setUseRecommendedVoice(e.target.checked)}
                className="accent-[#e09f3e]"
              />
              <span>
                Use suggested voice ({result.recommendedVoice}) instead of {selectedVoice.name}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() =>
                onSendToEditor({
                  transcript: editableTranscript,
                  stylePrompt: result.suggestedStylePrompt,
                  voiceId: chosenVoiceId,
                  speed: result.recommendedSpeed,
                })
              }
              className="px-4 py-2.5 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-[#eceef2] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Send to TTS Editor</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={isGenerating || !editableTranscript.trim()}
              onClick={() =>
                onRevoiceNow({
                  transcript: editableTranscript,
                  stylePrompt: result.suggestedStylePrompt,
                  voiceId: chosenVoiceId,
                  speed: result.recommendedSpeed,
                })
              }
              className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.08] disabled:text-white/30 text-[#090a0e] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Re-Voice Now ({chosenVoiceLabel})</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
