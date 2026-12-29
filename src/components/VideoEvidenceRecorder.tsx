import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  arrayBufferToBase64,
  MAX_VIDEO_BYTES,
  sha256HexBytes,
} from '../services/videoEvidenceService';
import type { AttachedVideoEvidence } from '../types/skillcheck';

interface VideoEvidenceRecorderProps {
  value: AttachedVideoEvidence | null;
  onChange: (next: AttachedVideoEvidence | null) => void;
  disabled?: boolean;
}

const MAX_DURATION_SEC = 30;

function notifyBackdropRecordingState(active: boolean) {
  if (typeof document !== 'undefined') {
    document.body.dataset.videoRecording = active ? 'true' : 'false';
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<boolean>('skillcheck:recording', { detail: active }));
  }
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function readVideoDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    const done = (dur: number) => {
      vid.onloadedmetadata = null;
      vid.onerror = null;
      resolve(Number.isFinite(dur) && dur > 0 ? Math.min(dur, 120) : 0);
    };
    vid.onloadedmetadata = () => done(vid.duration);
    vid.onerror = () => done(0);
    vid.src = url;
    setTimeout(() => done(0), 2000);
  });
}

export function VideoEvidenceRecorder({
  value,
  onChange,
  disabled = false,
}: VideoEvidenceRecorderProps) {
  const [recordingSource, setRecordingSource] = useState<'webcam' | 'screen' | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(MAX_DURATION_SEC);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Automatically pause/resume the Theatre.js deep-space loop during video recording
  useEffect(() => {
    notifyBackdropRecordingState(Boolean(recordingSource));
    return () => {
      if (recordingSource) {
        notifyBackdropRecordingState(false);
      }
    };
  }, [recordingSource]);

  useEffect(() => {
    return () => {
      clearTimer();
      stopTracks();
      notifyBackdropRecordingState(false);
    };
  }, [clearTimer, stopTracks]);

  const finalizeBlob = useCallback(
    async (
      blob: Blob,
      source: 'webcam' | 'screen' | 'upload',
      durationHintSec: number
    ) => {
      setProcessing(true);
      setError(null);
      try {
        if (blob.size === 0) {
          throw new Error('Recorded video was empty. Please try again.');
        }
        if (blob.size > MAX_VIDEO_BYTES) {
          throw new Error(
            `Video size is ${(blob.size / (1024 * 1024)).toFixed(2)} MB, exceeding the 3.5 MB limit. Record a shorter clip or compress it.`
          );
        }

        const buffer = await blob.arrayBuffer();
        const [videoHashSha256, base64Data] = await Promise.all([
          sha256HexBytes(buffer),
          Promise.resolve(arrayBufferToBase64(buffer)),
        ]);

        const previewUrl = URL.createObjectURL(blob);
        const measuredDuration =
          durationHintSec > 0 ? durationHintSec : await readVideoDuration(previewUrl);

        if (value?.previewUrl) {
          URL.revokeObjectURL(value.previewUrl);
        }

        onChange({
          blob,
          previewUrl,
          mimeType: (blob.type || 'video/webm').split(';')[0].trim().toLowerCase(),
          byteLength: blob.size,
          durationSec: Math.round(measuredDuration * 10) / 10,
          base64Data,
          videoHashSha256,
          source,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to process video file.');
      } finally {
        setProcessing(false);
      }
    },
    [onChange, value?.previewUrl]
  );

  const stopRecording = useCallback(() => {
    clearTimer();
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    setRecordingSource(null);
  }, [clearTimer]);

  const startRecording = async (source: 'webcam' | 'screen') => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
      setError('Media recording is unavailable in this browser. Use the video upload option.');
      return;
    }

    try {
      let stream: MediaStream;
      if (source === 'webcam') {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 480 }, height: { ideal: 270 }, frameRate: { ideal: 15, max: 20 } },
          audio: true,
        });
      } else {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: 480 }, height: { ideal: 270 }, frameRate: { ideal: 10, max: 15 } },
          audio: false,
        });
        let combinedTracks = [...displayStream.getVideoTracks()];
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          combinedTracks = [...combinedTracks, ...micStream.getAudioTracks()];
        } catch {
          // Screen-only fallback if mic permission declined
        }
        stream = new MediaStream(combinedTracks);
      }

      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = pickSupportedMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 200_000,
        audioBitsPerSecond: 48_000,
      });

      startedAtRef.current = Date.now();
      setSecondsLeft(MAX_DURATION_SEC);
      setRecordingSource(source);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        clearTimer();
        stopTracks();
        const elapsedSec = Math.min(MAX_DURATION_SEC, (Date.now() - startedAtRef.current) / 1000);
        const type = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type });
        setRecordingSource(null);
        void finalizeBlob(blob, source, elapsedSec);
      };

      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
        };
      });

      mediaRecorderRef.current = recorder;
      recorder.start(1000);

      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        const remaining = Math.max(0, MAX_DURATION_SEC - elapsed);
        setSecondsLeft(remaining);
        if (remaining <= 0) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      stopTracks();
      clearTimer();
      setRecordingSource(null);
      setError(
        err instanceof Error
          ? `Could not start ${source} recording: ${err.message}`
          : `Could not access ${source}. Check permissions or upload a short .webm/.mp4 file.`
      );
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setError('Please select a valid .webm or .mp4 video file.');
      return;
    }
    void finalizeBlob(file, 'upload', 0);
  };

  const handleRemove = () => {
    if (value?.previewUrl) {
      URL.revokeObjectURL(value.previewUrl);
    }
    onChange(null);
    setError(null);
  };

  return (
    <div className="glass-panel rounded-[10px] p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-[#F5F5F5]">
          Video Defense (15–30s)
        </p>
        <span className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
          {value
            ? `${Math.round(value.byteLength / 1024)} KB · ${value.durationSec || 0}s · ${value.source.toUpperCase()}`
            : 'Optional · Max 3.5 MB'}
        </span>
      </div>

      <p className="text-[12.5px] leading-relaxed text-[#A4A8B0]">
        Record a short webcam or screen walkthrough defending your work. Video bytes are hashed with SHA-256 and kept strictly private from public credentials.
      </p>

      {recordingSource ? (
        <div className="border border-red-500/40 bg-red-950/45 rounded-[8px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[12px] text-red-200 tabular-nums">
            RECORDING {recordingSource.toUpperCase()} · AUTO-STOP 00:{String(secondsLeft).padStart(2, '0')}
          </div>
          <button
            type="button"
            onClick={stopRecording}
            className="px-3.5 py-1.5 text-[12px] font-semibold bg-red-500 text-white rounded-[6px] hover:bg-red-400 cursor-pointer"
          >
            Stop &amp; Preview
          </button>
        </div>
      ) : value ? (
        <div className="space-y-3">
          <video
            src={value.previewUrl}
            controls
            className="w-full max-h-[240px] bg-black border border-white/[0.1] rounded-[6px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#A4A8B0]">
            <span className="truncate" title={value.videoHashSha256}>
              SHA-256: {value.videoHashSha256.slice(0, 16)}…{value.videoHashSha256.slice(-8)}
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={handleRemove}
              className="px-2.5 py-1 border border-white/[0.12] bg-[#0B0D11] text-[#F5F5F5] rounded-[6px] hover:border-red-400/60 hover:text-red-300 cursor-pointer disabled:opacity-50"
            >
              Retake / Remove
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={disabled || processing}
            onClick={() => void startRecording('webcam')}
            className="px-3.5 py-2 text-[12px] font-medium border border-white/[0.14] bg-[#0B0D11] text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Record Webcam + Mic
          </button>
          <button
            type="button"
            disabled={disabled || processing}
            onClick={() => void startRecording('screen')}
            className="px-3.5 py-2 text-[12px] font-medium border border-white/[0.14] bg-[#0B0D11] text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Record Screen + Mic
          </button>
          <button
            type="button"
            disabled={disabled || processing}
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 text-[12px] font-medium border border-white/[0.1] bg-white/[0.04] text-[#A4A8B0] rounded-[6px] hover:text-[#F5F5F5] hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-50"
          >
            {processing ? 'Processing…' : 'Upload Short Video'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/webm,video/mp4,video/quicktime"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      )}

      {error && (
        <div className="p-3 border border-red-500/35 bg-red-950/40 rounded-[6px] text-[12px] text-red-200">
          {error}
        </div>
      )}
    </div>
  );
}
