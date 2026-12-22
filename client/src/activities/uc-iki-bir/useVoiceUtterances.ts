import { useEffect, useRef, useState } from 'react';
import { openPreferredAudioStream } from '../../utils/deviceStorage';

export interface VoiceUtterancePayload {
    audioBase64: string;
    durationMs: number;
}

interface UseVoiceUtterancesOptions {
    /** Mikrofonun açık tutulacağı aşamalar (countdown + speak_teams + guessing) */
    micOpen: boolean;
    /** Söylenen cümlelerin sunucuya gönderileceği aşamalar (speak_teams + guessing) */
    listenActive: boolean;
    onUtterance: (payload: VoiceUtterancePayload) => void;
}

const TARGET_SAMPLE_RATE = 16000;
const SPEECH_START_RMS = 0.016;
const SPEECH_CONT_RMS = 0.010;
const PRE_ROLL_MS = 220;
const END_SILENCE_MS = 380;
const MIN_UTTERANCE_MS = 280;
const MAX_UTTERANCE_MS = 2600;

function downsampleFloat32(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
    if (srcRate === dstRate) return input;
    const ratio = srcRate / dstRate;
    const outLen = Math.max(1, Math.floor(input.length / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const start = Math.floor(i * ratio);
        const end = Math.min(input.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        let count = 0;
        for (let j = start; j < end; j++) {
            sum += input[j];
            count++;
        }
        out[i] = count > 0 ? sum / count : input[Math.min(input.length - 1, start)];
    }
    return out;
}

function encodeWavBase64(chunks: Float32Array[], sampleRate: number): string {
    let totalSamples = 0;
    for (const c of chunks) totalSamples += c.length;
    const dataBytes = totalSamples * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);

    const writeStr = (off: number, str: string) => {
        for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // 16-bit
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 44;
    for (const chunk of chunks) {
        for (let i = 0; i < chunk.length; i++) {
            const s = Math.max(-1, Math.min(1, chunk[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
            offset += 2;
        }
    }

    const bytes = new Uint8Array(buffer);
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
        binary += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(binary);
}

/**
 * 16kHz Mono PCM WAV ses yakalayıcı (VAD + pre-roll).
 * Konuşulan her kısa takım / futbolcu ifadesini ayrı WAV olarak döndürür.
 */
export function useVoiceUtterances({
    micOpen,
    listenActive,
    onUtterance,
}: UseVoiceUtterancesOptions) {
    const [micLevel, setMicLevel] = useState(0);
    const [isCapturing, setIsCapturing] = useState(false);
    const [micError, setMicError] = useState<string | null>(null);

    const listenActiveRef = useRef(listenActive);
    listenActiveRef.current = listenActive;
    const onUtteranceRef = useRef(onUtterance);
    onUtteranceRef.current = onUtterance;

    useEffect(() => {
        if (!micOpen) {
            setMicLevel(0);
            setIsCapturing(false);
            setMicError(null);
            return;
        }

        let cancelled = false;
        let stream: MediaStream | null = null;
        let ctx: AudioContext | null = null;
        let source: MediaStreamAudioSourceNode | null = null;
        let proc: ScriptProcessorNode | null = null;

        let preRoll: Float32Array[] = [];
        let preRollSamples = 0;
        let activeChunks: Float32Array[] = [];
        let activeSamples = 0;
        let recording = false;
        let loudStreak = 0;
        let silenceMs = 0;

        const maxPreRollSamples = Math.round((PRE_ROLL_MS / 1000) * TARGET_SAMPLE_RATE);

        const flushUtterance = () => {
            if (!recording) return;
            const durationMs = Math.round((activeSamples / TARGET_SAMPLE_RATE) * 1000);
            const chunksToSend = activeChunks;
            activeChunks = [];
            activeSamples = 0;
            recording = false;
            loudStreak = 0;
            silenceMs = 0;
            setIsCapturing(false);

            if (durationMs >= MIN_UTTERANCE_MS && chunksToSend.length > 0 && listenActiveRef.current) {
                const audioBase64 = encodeWavBase64(chunksToSend, TARGET_SAMPLE_RATE);
                onUtteranceRef.current({ audioBase64, durationMs });
            }
        };

        const start = async () => {
            try {
                stream = await openPreferredAudioStream();
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }

                const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
                ctx = new AudioCtx();
                if (ctx.state === 'suspended') {
                    await ctx.resume().catch(() => { });
                }

                source = ctx.createMediaStreamSource(stream);
                proc = ctx.createScriptProcessor(2048, 1, 1);

                // Mute monitor output so the user doesn't hear themselves
                const silentGain = ctx.createGain();
                silentGain.gain.value = 0;
                source.connect(proc);
                proc.connect(silentGain);
                silentGain.connect(ctx.destination);

                setMicError(null);

                proc.onaudioprocess = (e) => {
                    if (cancelled || !ctx) return;
                    const input = e.inputBuffer.getChannelData(0);
                    let sumSq = 0;
                    for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
                    const rms = Math.sqrt(sumSq / input.length);
                    setMicLevel(Math.min(1, rms * 10));

                    const ds = downsampleFloat32(input, ctx.sampleRate, TARGET_SAMPLE_RATE);
                    const chunkMs = (ds.length / TARGET_SAMPLE_RATE) * 1000;

                    if (!listenActiveRef.current) {
                        if (recording) {
                            activeChunks = [];
                            activeSamples = 0;
                            recording = false;
                            loudStreak = 0;
                            silenceMs = 0;
                            setIsCapturing(false);
                        }
                        return;
                    }

                    if (!recording) {
                        preRoll.push(ds);
                        preRollSamples += ds.length;
                        while (preRollSamples > maxPreRollSamples && preRoll.length > 1) {
                            const removed = preRoll.shift()!;
                            preRollSamples -= removed.length;
                        }

                        if (rms >= SPEECH_START_RMS) {
                            loudStreak++;
                            if (loudStreak >= 2) {
                                recording = true;
                                silenceMs = 0;
                                activeChunks = [...preRoll];
                                activeSamples = preRollSamples;
                                preRoll = [];
                                preRollSamples = 0;
                                setIsCapturing(true);
                            }
                        } else {
                            loudStreak = 0;
                        }
                    } else {
                        activeChunks.push(ds);
                        activeSamples += ds.length;
                        const activeMs = (activeSamples / TARGET_SAMPLE_RATE) * 1000;

                        if (rms < SPEECH_CONT_RMS) {
                            silenceMs += chunkMs;
                        } else {
                            silenceMs = 0;
                        }

                        if (silenceMs >= END_SILENCE_MS || activeMs >= MAX_UTTERANCE_MS) {
                            flushUtterance();
                        }
                    }
                };
            } catch (err: any) {
                if (!cancelled) {
                    setMicError(err?.message || 'Mikrofon açılamadı.');
                }
            }
        };

        start();

        return () => {
            cancelled = true;
            try { proc?.disconnect(); } catch { }
            try { source?.disconnect(); } catch { }
            try { ctx?.close(); } catch { }
            if (stream) {
                stream.getTracks().forEach((t) => t.stop());
            }
            setMicLevel(0);
            setIsCapturing(false);
        };
    }, [micOpen]);

    return { micLevel, isCapturing, micError };
}
