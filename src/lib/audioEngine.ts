/**
 * Audio processing utilities for Gemini 2.5 native TTS (24kHz 16-bit mono PCM -> RIFF WAV),
 * multi-chunk script splitting, seamless PCM stitching with natural pauses, and real waveform extraction.
 */

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Checks whether a decoded byte array begins with a standard RIFF/WAVE header.
 * If so, strips up to the 'data' subchunk payload to return pure raw PCM bytes.
 * Otherwise returns the raw PCM bytes unchanged.
 */
export function extractRawPcmBytes(bytes: Uint8Array): Uint8Array {
  if (
    bytes.byteLength >= 44 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  ) {
    // Walk subchunks to reliably locate 'data'
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 12;
    while (offset + 8 <= bytes.byteLength) {
      const id =
        String.fromCharCode(bytes[offset]) +
        String.fromCharCode(bytes[offset + 1]) +
        String.fromCharCode(bytes[offset + 2]) +
        String.fromCharCode(bytes[offset + 3]);
      const chunkSize = view.getUint32(offset + 4, true);
      if (id === "data") {
        const start = offset + 8;
        const end = Math.min(bytes.byteLength, start + chunkSize);
        return bytes.subarray(start, end);
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    return bytes.subarray(44);
  }
  return bytes;
}

/**
 * Reads the exact sample rate (Hz) from a RIFF/WAVE header if present.
 */
export function extractWavSampleRate(bytes: Uint8Array): number | null {
  if (
    bytes.byteLength >= 28 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const rate = view.getUint32(24, true);
    if (Number.isFinite(rate) && rate >= 8000 && rate <= 96000) {
      return rate;
    }
  }
  return null;
}

/**
 * Linearly resamples 16-bit signed mono PCM if a chunk arrives at a mismatched sample rate
 * so playback speed and vocal pitch stay identical across all chunks.
 */
export function resamplePcm16Mono(
  pcmBytes: Uint8Array,
  fromRate: number,
  toRate: number
): Uint8Array {
  if (!fromRate || !toRate || fromRate === toRate) return pcmBytes;
  const srcCount = Math.floor(pcmBytes.byteLength / 2);
  if (srcCount < 2) return pcmBytes;
  const dstCount = Math.max(1, Math.round((srcCount * toRate) / fromRate));
  const srcView = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
  const out = new Uint8Array(dstCount * 2);
  const dstView = new DataView(out.buffer);
  const ratio = (srcCount - 1) / Math.max(1, dstCount - 1);

  for (let i = 0; i < dstCount; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = srcView.getInt16(idx * 2, true);
    const s1 = srcView.getInt16(Math.min(srcCount - 1, idx + 1) * 2, true);
    const interp = Math.max(-32768, Math.min(32767, Math.round(s0 + (s1 - s0) * frac)));
    dstView.setInt16(i * 2, interp, true);
  }
  return out;
}

/**
 * Computes active-speech RMS (ignoring quiet background/silence windows) and peak sample amplitude
 * for 16-bit signed mono PCM bytes.
 */
function measureSpeechStats(pcmBytes: Uint8Array, sampleRate = 24000): {
  activeRms: number;
  peak: number;
} {
  const totalSamples = Math.floor(pcmBytes.byteLength / 2);
  if (totalSamples === 0) return { activeRms: 0, peak: 0 };

  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
  const windowSamples = Math.max(64, Math.floor(sampleRate * 0.02)); // 20ms windows
  const numWindows = Math.ceil(totalSamples / windowSamples);
  const speechThreshold = 280; // ~ -41 dBFS

  let activeSumSq = 0;
  let activeCount = 0;
  let globalSumSq = 0;
  let peak = 0;

  for (let w = 0; w < numWindows; w++) {
    const start = w * windowSamples;
    const end = Math.min(totalSamples, start + windowSamples);
    let winSumSq = 0;
    for (let i = start; i < end; i++) {
      const s = view.getInt16(i * 2, true);
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      const sq = s * s;
      winSumSq += sq;
      globalSumSq += sq;
    }
    const winLen = Math.max(1, end - start);
    const winRms = Math.sqrt(winSumSq / winLen);
    if (winRms >= speechThreshold) {
      activeSumSq += winSumSq;
      activeCount += winLen;
    }
  }

  const activeRms =
    activeCount > 0
      ? Math.sqrt(activeSumSq / activeCount)
      : Math.sqrt(globalSumSq / totalSamples);

  return { activeRms, peak };
}

/**
 * Gently trims only excess leading/trailing dead air (>140ms) on multi-chunk documentary segments
 * while keeping generous edge padding so initial consonants and soft breaths are never clipped.
 */
export function trimOuterSilenceEdges(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  edgePadMs = 80
): Uint8Array {
  const totalSamples = Math.floor(pcmBytes.byteLength / 2);
  if (totalSamples < sampleRate * 0.35) return pcmBytes;

  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
  const windowSamples = Math.max(64, Math.floor(sampleRate * 0.01)); // 10ms
  const numWindows = Math.ceil(totalSamples / windowSamples);
  const silentThreshold = 190; // ~ -45 dBFS conservative threshold so soft consonants stay safe

  let firstActive = 0;
  while (firstActive < numWindows) {
    const start = firstActive * windowSamples;
    const end = Math.min(totalSamples, start + windowSamples);
    let sumSq = 0;
    let maxAbs = 0;
    for (let i = start; i < end; i++) {
      const abs = Math.abs(view.getInt16(i * 2, true));
      if (abs > maxAbs) maxAbs = abs;
      sumSq += abs * abs;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    if (rms >= silentThreshold || maxAbs >= silentThreshold * 2.4) break;
    firstActive++;
  }

  let lastActive = numWindows - 1;
  while (lastActive > firstActive) {
    const start = lastActive * windowSamples;
    const end = Math.min(totalSamples, start + windowSamples);
    let sumSq = 0;
    let maxAbs = 0;
    for (let i = start; i < end; i++) {
      const abs = Math.abs(view.getInt16(i * 2, true));
      if (abs > maxAbs) maxAbs = abs;
      sumSq += abs * abs;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    if (rms >= silentThreshold || maxAbs >= silentThreshold * 2.4) break;
    lastActive--;
  }

  if (firstActive >= lastActive) return pcmBytes;

  const padWindows = Math.max(2, Math.round(edgePadMs / 10));
  const minLeadingWindowsToTrim = 14; // only trim if >140ms of dead air
  const startWin =
    firstActive > minLeadingWindowsToTrim ? Math.max(0, firstActive - padWindows) : 0;
  const trailingSilenceWindows = numWindows - 1 - lastActive;
  const endWin =
    trailingSilenceWindows > minLeadingWindowsToTrim
      ? Math.min(numWindows - 1, lastActive + padWindows)
      : numWindows - 1;

  const startByte = startWin * windowSamples * 2;
  const endByte = Math.min(pcmBytes.byteLength - (pcmBytes.byteLength % 2), (endWin + 1) * windowSamples * 2);
  if (endByte <= startByte) return pcmBytes;
  return pcmBytes.subarray(startByte, endByte);
}

/**
 * Concatenates multiple raw 16-bit mono PCM byte arrays with:
 * - Per-chunk active-speech RMS loudness leveling (clamped & peak-protected) so multi-part
 *   documentaries stay at one consistent volume level throughout
 * - Raised-cosine edge fades (16ms in / 22ms out) so joins are click-free and natural
 * - Sample-aligned silence padding between chunks
 */
export function concatenatePcmBuffers(
  chunks: Uint8Array[],
  pauseMs = 700,
  sampleRate = 24000,
  chunkRoles?: string[]
): Uint8Array {
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0];

  const stats = chunks.map((chunk) => measureSpeechStats(chunk, sampleRate));
  const validRms = stats
    .map((s) => s.activeRms)
    .filter((r) => r > 150)
    .sort((a, b) => a - b);

  // Use median active-speech RMS across chunks so one outlier doesn't skew the whole narration
  const targetRms =
    validRms.length > 0 ? validRms[Math.floor(validRms.length / 2)] : 0;

  const gains = chunks.map((_, idx) => {
    const { activeRms, peak } = stats[idx];
    if (targetRms <= 0 || activeRms <= 150) return 1.0;
    const role = chunkRoles?.[idx] || "";
    const roleBias =
      role === "whisper"
        ? 0.68
        : role === "hook" || role === "twist"
          ? 1.06
          : role === "suspense"
            ? 0.94
            : 1.0;
    let gain = (targetRms * roleBias) / activeRms;
    // Limit adjustment safely while preserving whisper intimacy and hook punch
    gain = Math.max(role === "whisper" ? 0.55 : 0.78, Math.min(1.28, gain));
    if (peak > 0) {
      const maxSafeGain = 31500 / peak;
      gain = Math.min(gain, maxSafeGain);
    }
    return gain;
  });

  const fadeInSamples = Math.max(32, Math.floor(sampleRate * 0.016)); // 16ms raised-cosine fade-in
  const fadeOutSamples = Math.max(32, Math.floor(sampleRate * 0.022)); // 22ms raised-cosine fade-out

  const bytesPerSample = 2; // 16-bit mono
  const rawSilenceBytes = Math.floor(sampleRate * bytesPerSample * (pauseMs / 1000));
  const alignedSilenceBytes = rawSilenceBytes - (rawSilenceBytes % bytesPerSample);

  let totalBytes = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunkLen = chunks[i].byteLength - (chunks[i].byteLength % 2);
    totalBytes += chunkLen;
    if (i < chunks.length - 1) {
      totalBytes += alignedSilenceBytes;
    }
  }

  const combined = new Uint8Array(totalBytes);
  const outView = new DataView(combined.buffer);
  let byteOffset = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const sampleCount = Math.floor(chunk.byteLength / 2);
    const inView = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const gain = gains[i];
    const applyFadeIn = Math.min(fadeInSamples, Math.floor(sampleCount / 4));
    const applyFadeOut = Math.min(fadeOutSamples, Math.floor(sampleCount / 4));

    for (let s = 0; s < sampleCount; s++) {
      let val = inView.getInt16(s * 2, true) * gain;
      if (s < applyFadeIn) {
        const t = (s + 0.5) / applyFadeIn;
        val *= 0.5 * (1 - Math.cos(Math.PI * t));
      } else if (s >= sampleCount - applyFadeOut) {
        const rem = sampleCount - 1 - s;
        const t = (rem + 0.5) / applyFadeOut;
        val *= 0.5 * (1 - Math.cos(Math.PI * t));
      }
      const clamped = Math.max(-32768, Math.min(32767, Math.round(val)));
      outView.setInt16(byteOffset, clamped, true);
      byteOffset += 2;
    }

    if (i < chunks.length - 1) {
      // Zero-filled silence padding already initialized in Uint8Array
      byteOffset += alignedSilenceBytes;
    }
  }

  return combined;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Wraps raw 16-bit signed little-endian mono PCM into a valid RIFF/WAV Blob.
 */
export function pcmToWavBlob(pcmBytes: Uint8Array, sampleRate = 24000): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcmBytes.byteLength - (pcmBytes.byteLength % blockAlign);

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");

  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(pcmBytes.subarray(0, dataSize));
  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Trims sluggish leading/trailing dead air and tightens overly long internal pauses
 * inside 16-bit mono PCM for punchy YouTube Shorts pacing with smooth zero-pop fades.
 */
export function trimPcmSilenceAndGaps(
  pcmBytes: Uint8Array,
  options: {
    sampleRate?: number;
    maxInternalSilenceMs?: number;
    edgePadMs?: number;
  } = {}
): Uint8Array {
  const sampleRate = options.sampleRate ?? 24000;
  const maxInternalSilenceMs = options.maxInternalSilenceMs ?? 260;
  const edgePadMs = options.edgePadMs ?? 35;

  const totalSamples = Math.floor(pcmBytes.byteLength / 2);
  if (totalSamples < sampleRate * 0.25) return pcmBytes;

  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
  const samples = new Int16Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    samples[i] = view.getInt16(i * 2, true);
  }

  const windowSamples = Math.max(64, Math.floor(sampleRate * 0.01)); // 10ms RMS windows
  const numWindows = Math.ceil(totalSamples / windowSamples);
  const silentThreshold = 260; // ~ -42 dBFS for 16-bit PCM
  const isSilentWindow = new Uint8Array(numWindows);

  for (let w = 0; w < numWindows; w++) {
    const start = w * windowSamples;
    const end = Math.min(totalSamples, start + windowSamples);
    let sumSq = 0;
    let maxAbs = 0;
    for (let i = start; i < end; i++) {
      const abs = Math.abs(samples[i]);
      if (abs > maxAbs) maxAbs = abs;
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    isSilentWindow[w] = rms < silentThreshold && maxAbs < silentThreshold * 2.2 ? 1 : 0;
  }

  let firstActive = 0;
  while (firstActive < numWindows && isSilentWindow[firstActive] === 1) {
    firstActive++;
  }
  let lastActive = numWindows - 1;
  while (lastActive >= firstActive && isSilentWindow[lastActive] === 1) {
    lastActive--;
  }

  if (firstActive >= lastActive) return pcmBytes;

  const edgePadWindows = Math.max(1, Math.round(edgePadMs / 10));
  const maxSilentWindows = Math.max(8, Math.round(maxInternalSilenceMs / 10));
  const startWin = Math.max(0, firstActive - edgePadWindows);
  const endWin = Math.min(numWindows - 1, lastActive + edgePadWindows);

  const keptRanges: Array<{ startSample: number; endSample: number }> = [];
  let runStart = startWin;
  let silentStreak = 0;

  for (let w = startWin; w <= endWin; w++) {
    if (isSilentWindow[w] === 1 && w > firstActive && w < lastActive) {
      silentStreak++;
      if (silentStreak === maxSilentWindows + 1) {
        // End current kept run right after allowed pause windows
        const cutSample = Math.min(totalSamples, w * windowSamples);
        if (cutSample > runStart * windowSamples) {
          keptRanges.push({ startSample: runStart * windowSamples, endSample: cutSample });
        }
      }
    } else {
      if (silentStreak > maxSilentWindows) {
        // Resume cleanly just before next speech window
        runStart = Math.max(startWin, w - 1);
      }
      silentStreak = 0;
    }
  }

  const finalEndSample = Math.min(totalSamples, (endWin + 1) * windowSamples);
  if (silentStreak <= maxSilentWindows && finalEndSample > runStart * windowSamples) {
    keptRanges.push({ startSample: runStart * windowSamples, endSample: finalEndSample });
  }

  if (keptRanges.length === 0) return pcmBytes;

  const fadeSamples = Math.min(96, Math.floor(sampleRate * 0.004)); // 4ms click-free edge ramp
  let outLength = 0;
  for (const r of keptRanges) {
    outLength += Math.max(0, r.endSample - r.startSample);
  }

  const outSamples = new Int16Array(outLength);
  let writeIdx = 0;
  for (let idx = 0; idx < keptRanges.length; idx++) {
    const r = keptRanges[idx];
    const len = r.endSample - r.startSample;
    for (let j = 0; j < len; j++) {
      let val = samples[r.startSample + j];
      if (idx > 0 && j < fadeSamples) {
        val = Math.round(val * (j / fadeSamples));
      } else if (idx < keptRanges.length - 1 && j >= len - fadeSamples) {
        val = Math.round(val * ((len - 1 - j) / fadeSamples));
      }
      outSamples[writeIdx++] = val;
    }
  }

  const outBytes = new Uint8Array(outLength * 2);
  const outView = new DataView(outBytes.buffer);
  for (let i = 0; i < outLength; i++) {
    outView.setInt16(i * 2, outSamples[i], true);
  }
  return outBytes;
}

/**
 * Applies YouTube Shorts broadcast vocal EQ, gentle studio compression, and -1 dBTP peak normalization
 * to a stitched WAV Blob using Web Audio OfflineAudioContext.
 */
export async function masterShortsWavBlob(wavBlob: Blob): Promise<Blob> {
  try {
    const arrayBuffer = await wavBlob.arrayBuffer();
    const targetRate = extractWavSampleRate(new Uint8Array(arrayBuffer)) || 24000;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let decodeCtx: AudioContext;
    try {
      decodeCtx = new AudioCtx({ sampleRate: targetRate });
    } catch {
      decodeCtx = new AudioCtx();
    }
    let decodedBuffer: AudioBuffer;
    try {
      decodedBuffer = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      await decodeCtx.close();
    }

    const sampleRate = targetRate;
    const renderedLength = Math.max(
      1,
      Math.ceil(decodedBuffer.duration * sampleRate)
    );
    const offline = new OfflineAudioContext(1, renderedLength, sampleRate);
    const source = offline.createBufferSource();
    source.buffer = decodedBuffer;

    // 1. Clean low-end rumble below 85 Hz
    const hpf = offline.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.value = 85;
    hpf.Q.value = 0.7;

    // 2. Warm baritone body lift at 190 Hz
    const chestWarmth = offline.createBiquadFilter();
    chestWarmth.type = "peaking";
    chestWarmth.frequency.value = 190;
    chestWarmth.Q.value = 1.0;
    chestWarmth.gain.value = 2.4;

    // 3. Subtle mid-boxiness cut at 480 Hz for crisp intelligibility
    const boxCut = offline.createBiquadFilter();
    boxCut.type = "peaking";
    boxCut.frequency.value = 480;
    boxCut.Q.value = 1.2;
    boxCut.gain.value = -1.5;

    // 4. Mobile speaker vocal presence shelf at 3.1 kHz
    const presence = offline.createBiquadFilter();
    presence.type = "highshelf";
    presence.frequency.value = 3100;
    presence.gain.value = 3.2;

    // 5. Studio vocal compressor for consistent Shorts punch
    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    source.connect(hpf);
    hpf.connect(chestWarmth);
    chestWarmth.connect(boxCut);
    boxCut.connect(presence);
    presence.connect(compressor);
    compressor.connect(offline.destination);

    source.start(0);
    const rendered = await offline.startRendering();
    const floatData = rendered.getChannelData(0);

    // Peak normalize cleanly to ~ -1.0 dBTP (0.89)
    let peak = 0;
    for (let i = 0; i < floatData.length; i++) {
      const abs = Math.abs(floatData[i]);
      if (abs > peak) peak = abs;
    }
    const gain = peak > 0.001 ? Math.min(2.2, 0.89 / peak) : 1.0;

    const pcmBytes = new Uint8Array(floatData.length * 2);
    const view = new DataView(pcmBytes.buffer);
    for (let i = 0; i < floatData.length; i++) {
      const clamped = Math.max(-1, Math.min(1, floatData[i] * gain));
      view.setInt16(i * 2, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
    }

    return pcmToWavBlob(pcmBytes, sampleRate);
  } catch {
    return wavBlob;
  }
}

/**
 * Splits a long YouTube script (> maxChars) cleanly by paragraphs and Bengali/English sentences.
 */
export function splitScriptIntoChunks(script: string, maxChars = 480): string[] {
  const cleaned = script.trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = cleaned
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = "";
    }
  };

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      if (!current) {
        current = para;
      } else if (current.length + 1 + para.length <= maxChars) {
        current = `${current}\n${para}`;
      } else {
        pushCurrent();
        current = para;
      }
      continue;
    }

    // Paragraph exceeds maxChars: split along English (.!?) and Bengali dari (।) sentence boundaries
    // without prematurely flushing a short opening paragraph (e.g. a 35-char hook).
    const sentences = para.match(/[^.!?।\n]+[.!?।]+["”’'»)]*\s*|[^.!?।\n]+$/g) || [para];
    let firstInPara = true;
    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;
      const sep = firstInPara ? "\n" : " ";
      firstInPara = false;

      if (sentence.length > maxChars) {
        pushCurrent();
        const words = sentence.split(/\s+/);
        for (const word of words) {
          if (!current) {
            current = word;
          } else if (current.length + 1 + word.length <= maxChars) {
            current = `${current} ${word}`;
          } else {
            pushCurrent();
            current = word;
          }
        }
        pushCurrent();
      } else if (!current) {
        current = sentence;
      } else if (current.length + sep.length + sentence.length <= maxChars) {
        current = `${current}${sep}${sentence}`;
      } else {
        pushCurrent();
        current = sentence;
      }
    }
  }

  pushCurrent();
  return chunks;
}

/**
 * Decodes an audio Blob using Web Audio API to extract real normalized waveform peaks.
 */
export async function extractWaveformPeaks(blob: Blob, barCount = 72): Promise<number[]> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const channelData = audioBuffer.getChannelData(0);
      const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
      const peaks: number[] = [];
      let maxPeak = 0.001;

      for (let i = 0; i < barCount; i++) {
        const start = i * blockSize;
        const end = Math.min(channelData.length, start + blockSize);
        let sumSq = 0;
        let maxAbs = 0;
        for (let j = start; j < end; j++) {
          const val = Math.abs(channelData[j]);
          if (val > maxAbs) maxAbs = val;
          sumSq += val * val;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, end - start));
        const combined = rms * 0.65 + maxAbs * 0.35;
        peaks.push(combined);
        if (combined > maxPeak) maxPeak = combined;
      }

      return peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
    } finally {
      await ctx.close();
    }
  } catch {
    return Array.from({ length: barCount }, (_, i) => 0.18 + 0.35 * Math.abs(Math.sin(i * 0.45)));
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read audio file."));
    reader.readAsDataURL(blob);
  });
}

export function estimateSpeechSeconds(text: string, speed = 1.0): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  // ~140 WPM baseline adjusted for pacing multiplier
  return Math.max(1, Math.round(((words / 140) * 60) / Math.max(0.7, speed)));
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export interface PreparedAudioDownload {
  blob: Blob;
  blobUrl: string;
  serverDownloadUrl: string | null;
  filename: string;
}

export async function exportMp3WithFallback(
  wavBlob: Blob,
  filename = "voiceover.mp3"
): Promise<PreparedAudioDownload> {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
  const DIRECT_LIMIT = 3_500_000;
  let response: Response;

  if (wavBlob.size <= DIRECT_LIMIT) {
    response = await fetch(
      `/api/convert-mp3?filename=${encodeURIComponent(safeFilename)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "audio/wav",
        },
        body: wavBlob,
      }
    );
  } else {
    const CHUNK_SIZE = 2_000_000;
    const totalChunks = Math.ceil(wavBlob.size / CHUNK_SIZE);
    const uploadId = `mp3_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(wavBlob.size, start + CHUNK_SIZE);
      const chunkSlice = wavBlob.slice(start, end);
      const chunkResp = await fetch("/api/convert-mp3-chunk", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Upload-Id": uploadId,
          "X-Chunk-Index": String(i),
          "X-Total-Chunks": String(totalChunks),
        },
        body: chunkSlice,
      });
      if (!chunkResp.ok) {
        const errData = await chunkResp.json().catch(() => ({}));
        throw new Error(
          errData.message || `MP3 chunk upload failed (HTTP ${chunkResp.status}).`
        );
      }
    }

    response = await fetch("/api/convert-mp3-finish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uploadId, filename: safeFilename }),
    });
  }

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(
      errData.message || `MP3 encoding failed (HTTP ${response.status}).`
    );
  }

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("text/html")) {
    throw new Error("Server returned HTML instead of MP3 audio. Please try WAV download.");
  }

  const rawBlob = await response.blob();
  if (rawBlob.size < 128) {
    throw new Error("Encoded MP3 file was empty. Please try WAV download.");
  }
  const blob =
    rawBlob.type === "audio/mpeg"
      ? rawBlob
      : new Blob([rawBlob], { type: "audio/mpeg" });

  const token = response.headers.get("X-Download-Token");
  const serverDownloadUrl = token
    ? `/api/download-file/${encodeURIComponent(token)}?name=${encodeURIComponent(safeFilename)}`
    : null;
  const blobUrl = URL.createObjectURL(blob);

  return {
    blob,
    blobUrl,
    serverDownloadUrl,
    filename: safeFilename,
  };
}

export async function convertWavBlobToMp3(wavBlob: Blob): Promise<Blob> {
  const prepared = await exportMp3WithFallback(wavBlob, "voiceover.mp3");
  URL.revokeObjectURL(prepared.blobUrl);
  return prepared.blob;
}

export function triggerBlobDownload(blob: Blob, filename: string): string {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.style.display = "none";
  a.href = url;
  a.download = safeFilename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 500);
  // Keep blob URL alive for 60s so slow mobile/desktop download managers never lose it mid-save
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return url;
}

export function triggerUrlDownload(url: string, filename: string): void {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
  const a = document.createElement("a");
  a.style.display = "none";
  a.href = url;
  a.download = safeFilename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 500);
}

