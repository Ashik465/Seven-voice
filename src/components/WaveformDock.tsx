import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Download,
  Volume2,
  VolumeX,
  Eye,
  PanelLeftOpen,
  Camera,
  Loader2,
} from "lucide-react";
import {
  exportMp3WithFallback,
  formatDuration,
  triggerBlobDownload,
  triggerUrlDownload,
  type PreparedAudioDownload,
} from "../lib/audioEngine";
import type { StageCameraPreset } from "./StudioStage3D";

export interface ActiveTrack {
  id: string;
  title: string;
  voiceId: string;
  url: string;
  wavBlob?: Blob;
  durationSec: number;
  peaks: number[];
  sampleRate?: number;
}

interface WaveformDockProps {
  track: ActiveTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  muted: boolean;
  accentColor: string;
  zenMode: boolean;
  cameraPreset: StageCameraPreset;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onCycleRate: () => void;
  onToggleMute: () => void;
  onToggleZen: () => void;
  onSelectCamera: (preset: StageCameraPreset) => void;
  onError?: (message: string) => void;
}

export function WaveformDock({
  track,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  muted,
  accentColor,
  zenMode,
  cameraPreset,
  onTogglePlay,
  onSeek,
  onCycleRate,
  onToggleMute,
  onToggleZen,
  onSelectCamera,
  onError,
}: WaveformDockProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isExportingMp3, setIsExportingMp3] = useState(false);
  const [preparedMp3, setPreparedMp3] = useState<{
    trackId: string;
    download: PreparedAudioDownload;
  } | null>(null);
  const [dockMessage, setDockMessage] = useState<{
    type: "ready" | "error";
    text: string;
    href?: string;
    filename?: string;
  } | null>(null);

  const effectiveDuration = duration > 0 ? duration : track?.durationSec || 0;
  const progress = effectiveDuration > 0 ? Math.min(1, currentTime / effectiveDuration) : 0;

  useEffect(() => {
    setDockMessage(null);
    setPreparedMp3((prev) => {
      if (prev && prev.trackId !== track?.id) {
        URL.revokeObjectURL(prev.download.blobUrl);
        return null;
      }
      return prev;
    });
  }, [track?.id]);

  // Draw crisp, devicePixelRatio-aware interactive waveform bars
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(32, Math.floor(rect.height));

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const peaks =
      track?.peaks && track.peaks.length > 0
        ? track.peaks
        : Array.from({ length: 64 }, (_, i) => 0.12 + 0.08 * Math.sin(i * 0.5));

    const barCount = peaks.length;
    const gap = 2;
    const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);
    const midY = h / 2;

    for (let i = 0; i < barCount; i++) {
      const x = i * (barW + gap);
      const frac = i / barCount;
      const amp = peaks[i];
      const barH = Math.max(3, amp * (h - 6));

      if (!track) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
      } else if (frac <= progress) {
        ctx.fillStyle = accentColor;
      } else {
        ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
      }

      const radius = Math.min(1.5, barW / 2);
      const y = midY - barH / 2;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, radius);
      ctx.fill();
    }
  }, [track, progress, accentColor]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!track || effectiveDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * effectiveDuration);
  };

  const safeVoiceSlug = track
    ? track.voiceId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "voice"
    : "voice";
  const wavFilename = track ? `voxgemini-${safeVoiceSlug}-${track.id.slice(0, 6)}.wav` : "voiceover.wav";
  const mp3Filename = track ? `voxgemini-${safeVoiceSlug}-${track.id.slice(0, 6)}.mp3` : "voiceover.mp3";

  const handleDownloadMp3 = async () => {
    if (!track || !track.wavBlob || isExportingMp3) return;
    setDockMessage(null);

    // If already encoded for this track, trigger immediately within user gesture via in-memory audio/mpeg blobUrl
    if (preparedMp3 && preparedMp3.trackId === track.id) {
      const targetUrl = preparedMp3.download.blobUrl;
      triggerUrlDownload(targetUrl, preparedMp3.download.filename);
      setDockMessage({
        type: "ready",
        text: "MP3 ready",
        href: targetUrl,
        filename: preparedMp3.download.filename,
      });
      return;
    }

    setIsExportingMp3(true);
    try {
      const result = await exportMp3WithFallback(track.wavBlob, mp3Filename);
      setPreparedMp3({ trackId: track.id, download: result });
      const targetUrl = result.blobUrl;
      triggerUrlDownload(targetUrl, result.filename);
      setDockMessage({
        type: "ready",
        text: "MP3 ready (ডাউনলোড না হলে Save MP3 Now ক্লিক করুন)",
        href: targetUrl,
        filename: result.filename,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to export MP3. Try WAV download instead.";
      setDockMessage({ type: "error", text: msg });
      onError?.(msg);
    } finally {
      setIsExportingMp3(false);
    }
  };

  const handleDownloadWav = () => {
    if (!track) return;
    setDockMessage(null);
    if (track.wavBlob) {
      const wavObjUrl = triggerBlobDownload(
        track.wavBlob.type === "audio/wav"
          ? track.wavBlob
          : new Blob([track.wavBlob], { type: "audio/wav" }),
        wavFilename
      );
      setDockMessage({
        type: "ready",
        text: "WAV ready (ডাউনলোড না হলে Save ক্লিক করুন)",
        href: wavObjUrl,
        filename: wavFilename,
      });
    } else if (track.url) {
      triggerUrlDownload(track.url, wavFilename);
    }
  };

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[min(1220px,95vw)] pointer-events-auto space-y-2">
      {dockMessage && (
        <div
          className={`rounded-xl px-3.5 py-2 border text-xs flex flex-wrap items-center justify-between gap-2 shadow-lg ${
            dockMessage.type === "error"
              ? "bg-[#1a0f12]/95 border-red-500/40 text-red-200"
              : "bg-[#0e1017]/95 border-[#e09f3e]/40 text-[#f3e5c3]"
          }`}
        >
          <span>{dockMessage.text}</span>
          <div className="flex items-center gap-2 ml-auto">
            {dockMessage.href && (
              <a
                href={dockMessage.href}
                download={dockMessage.filename || mp3Filename}
                className="px-2.5 py-1 rounded-lg bg-[#e09f3e] hover:bg-[#eab054] text-[#090a0e] font-semibold transition-colors whitespace-nowrap"
              >
                {dockMessage.filename?.toLowerCase().endsWith(".wav") ? "Save WAV Now" : "Save MP3 Now"}
              </a>
            )}
            <button
              type="button"
              onClick={() => setDockMessage(null)}
              className="text-[11px] text-[#9da4b6] hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
      <div className="bg-[#0e1017]/95 border border-white/[0.09] rounded-2xl px-4 py-3 shadow-2xl">
        <div className="flex flex-wrap md:flex-nowrap items-center gap-3 md:gap-4">
          {/* Play/Pause + Track Metadata */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!track}
              aria-label={isPlaying ? "Pause audio" : "Play audio"}
              className="w-10 h-10 rounded-xl bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.07] disabled:text-white/30 text-[#090a0e] flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <div className="min-w-0 max-w-[190px] sm:max-w-[230px]">
              <p className="text-sm font-medium text-[#f1f3f7] truncate">
                {track ? track.title : "Ready to synthesize"}
              </p>
              <div className="flex items-center gap-1.5 text-xs text-[#8d94a6] whitespace-nowrap">
                <span className="text-[#e09f3e] font-medium">
                  {track ? track.voiceId : "No track loaded"}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {track ? `${(track.sampleRate || 24000) / 1000}kHz` : "24kHz PCM"}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Seekable Waveform */}
          <div className="flex-1 min-w-[160px] flex items-center gap-3">
            <span className="text-xs font-mono tabular-nums text-[#9da4b6] w-9 text-right shrink-0">
              {formatDuration(currentTime)}
            </span>
            <canvas
              ref={canvasRef}
              onClick={handleCanvasClick}
              title={track ? "Click waveform to seek" : undefined}
              className={`w-full h-9 block ${track ? "cursor-pointer" : "cursor-default"}`}
            />
            <span className="text-xs font-mono tabular-nums text-[#737a8c] w-9 shrink-0">
              {formatDuration(effectiveDuration)}
            </span>
          </div>

          {/* Transport Actions + MP3/WAV Downloads */}
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {zenMode && (
              <div className="hidden sm:flex items-center gap-1 bg-white/[0.04] border border-white/[0.07] p-1 rounded-lg mr-1">
                <Camera className="w-3.5 h-3.5 text-[#8d94a6] ml-1.5 mr-1 shrink-0" />
                {(["hero", "capsule", "wide"] as StageCameraPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onSelectCamera(preset)}
                    className={`px-2.5 py-1 text-xs rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      cameraPreset === preset
                        ? "bg-white/[0.12] text-white font-medium"
                        : "text-[#8d94a6] hover:text-white"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={onCycleRate}
              disabled={!track}
              title="Playback speed"
              className="px-2.5 py-2 rounded-lg text-xs font-mono tabular-nums text-[#b5bccb] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {playbackRate.toFixed(2).replace(/\.00$/, "")}x
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              disabled={!track}
              aria-label={muted ? "Unmute" : "Mute"}
              className="p-2 rounded-lg text-[#b5bccb] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {/* Primary MP3 Download */}
            <button
              type="button"
              onClick={handleDownloadMp3}
              disabled={!track || !track.wavBlob || isExportingMp3}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#e09f3e] hover:bg-[#eab054] disabled:bg-white/[0.05] disabled:text-white/30 text-[#090a0e] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {isExportingMp3 ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Encoding MP3...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>MP3</span>
                </>
              )}
            </button>

            {/* Secondary WAV Download */}
            <button
              type="button"
              onClick={handleDownloadWav}
              disabled={!track}
              title="Download uncompressed WAV"
              className="px-2.5 py-2 rounded-lg text-xs font-medium bg-white/[0.07] hover:bg-white/[0.13] disabled:bg-white/[0.03] text-[#eceef2] disabled:text-white/25 border border-white/[0.08] disabled:border-white/[0.05] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              WAV
            </button>

            <button
              type="button"
              onClick={onToggleZen}
              title="Toggle 3D Stage view (Shortcut: H)"
              className="px-3 py-2 rounded-lg text-xs font-medium text-[#b5bccb] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {zenMode ? (
                <>
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Show Studio</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">3D Stage</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
