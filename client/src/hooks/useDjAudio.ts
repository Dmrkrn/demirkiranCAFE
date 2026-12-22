import { useState, useCallback, useRef, useEffect } from 'react';
import type { AudioAppInfo } from '../types/electron';

interface UseDjAudioReturn {
    isDjActive: boolean;
    djStream: MediaStream | null;
    activeApp: AudioAppInfo | null;
    availableApps: AudioAppInfo[];
    isLoadingApps: boolean;
    djError: string | null;
    refreshApps: () => Promise<AudioAppInfo[]>;
    startDjAudio: (app: AudioAppInfo, onEnded?: () => void) => Promise<MediaStream | null>;
    stopDjAudio: () => void;
}

const DJ_WORKLET_CODE = `
class DjLoopbackProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.cap = 48000;
        this.left = new Float32Array(this.cap);
        this.right = new Float32Array(this.cap);
        this.writePos = 0;
        this.readPos = 0;
        this.available = 0;
        this.env = 0.1;
        this.gain = 1.0;
        this.silentBlocks = 0;
        this.port.onmessage = (e) => {
            const data = e.data;
            if (!data || !data.length) return;
            const frames = Math.floor(data.length / 2);
            for (let i = 0; i < frames; i++) {
                if (this.available >= this.cap) {
                    this.readPos = (this.readPos + 1) % this.cap;
                    this.available--;
                }
                this.left[this.writePos] = data[i * 2];
                this.right[this.writePos] = data[i * 2 + 1];
                this.writePos = (this.writePos + 1) % this.cap;
                this.available++;
            }
            if (this.available > 9600) {
                const drop = this.available - 3200;
                this.readPos = (this.readPos + drop) % this.cap;
                this.available -= drop;
            }
        };
    }
    process(_inputs, outputs) {
        const out = outputs[0];
        if (!out || out.length === 0) return true;
        const outL = out[0];
        const outR = out[1] || out[0];
        const n = outL.length;
        const bufL = new Float32Array(n);
        const bufR = new Float32Array(n);
        let peak = 0;
        for (let i = 0; i < n; i++) {
            if (this.available > 0) {
                const l = this.left[this.readPos];
                const r = this.right[this.readPos];
                bufL[i] = l;
                bufR[i] = r;
                const absL = Math.abs(l);
                const absR = Math.abs(r);
                if (absL > peak) peak = absL;
                if (absR > peak) peak = absR;
                this.readPos = (this.readPos + 1) % this.cap;
                this.available--;
            }
        }
        let targetGain = this.gain;
        if (peak >= 0.0003) {
            this.silentBlocks = 0;
            const alpha = peak > this.env ? 0.08 : 0.004;
            this.env += (peak - this.env) * alpha;
            targetGain = Math.min(20.0, Math.max(0.75, 0.68 / Math.max(this.env, 0.002)));
        } else {
            this.silentBlocks++;
            if (this.silentBlocks > 400) {
                targetGain = Math.min(this.gain, 4.0);
            }
        }
        this.gain += (targetGain - this.gain) * (targetGain < this.gain ? 0.2 : 0.01);
        const g = this.gain;
        for (let i = 0; i < n; i++) {
            let l = bufL[i] * g;
            let r = bufR[i] * g;
            const al = Math.abs(l);
            if (al > 0.85) l = Math.sign(l) * (0.85 + 0.13 * Math.tanh((al - 0.85) / 0.13));
            const ar = Math.abs(r);
            if (ar > 0.85) r = Math.sign(r) * (0.85 + 0.13 * Math.tanh((ar - 0.85) / 0.13));
            outL[i] = l;
            outR[i] = r;
        }
        return true;
    }
}
registerProcessor('dj-loopback-processor', DjLoopbackProcessor);
`;

export function useDjAudio(): UseDjAudioReturn {
    const streamRef = useRef<MediaStream | null>(null);
    const cleanupRef = useRef<(() => void) | null>(null);

    const [isDjActive, setIsDjActive] = useState(false);
    const [djStream, setDjStream] = useState<MediaStream | null>(null);
    const [activeApp, setActiveApp] = useState<AudioAppInfo | null>(null);
    const [availableApps, setAvailableApps] = useState<AudioAppInfo[]>([]);
    const [isLoadingApps, setIsLoadingApps] = useState(false);
    const [djError, setDjError] = useState<string | null>(null);

    const refreshApps = useCallback(async (): Promise<AudioAppInfo[]> => {
        if (!window.electronAPI || window.electronAPI.platform !== 'win32') {
            return [];
        }
        setIsLoadingApps(true);
        try {
            const apps = await window.electronAPI.listAudioApps();
            setAvailableApps(apps);
            return apps;
        } catch (err) {
            console.warn('⚠️ Uygulama ses listesi alınamadı:', err);
            return [];
        } finally {
            setIsLoadingApps(false);
        }
    }, []);

    const stopDjAudio = useCallback(() => {
        if (cleanupRef.current) {
            cleanupRef.current();
            cleanupRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(t => t.stop());
            streamRef.current = null;
        }
        setDjStream(null);
        setActiveApp(null);
        setIsDjActive(false);
    }, []);

    const startDjAudio = useCallback(async (app: AudioAppInfo, onEnded?: () => void): Promise<MediaStream | null> => {
        if (!window.electronAPI || window.electronAPI.platform !== 'win32') {
            setDjError('DJ Modu yalnızca Windows masaüstü uygulamasında desteklenir.');
            return null;
        }

        stopDjAudio();
        setDjError(null);

        let audioCtx: AudioContext | null = null;
        let unsubAudio: (() => void) | null = null;
        let unsubEnded: (() => void) | null = null;
        let workletNode: AudioWorkletNode | null = null;
        let compressorNode: DynamicsCompressorNode | null = null;

        const teardown = () => {
            if (unsubAudio) { unsubAudio(); unsubAudio = null; }
            if (unsubEnded) { unsubEnded(); unsubEnded = null; }
            if (workletNode) {
                try { workletNode.disconnect(); } catch { }
                workletNode = null;
            }
            if (compressorNode) {
                try { compressorNode.disconnect(); } catch { }
                compressorNode = null;
            }
            if (audioCtx) {
                try { audioCtx.close(); } catch { }
                audioCtx = null;
            }
            window.electronAPI?.stopDjLoopback().catch(() => { });
        };

        try {
            audioCtx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
            await audioCtx.resume();

            const blobUrl = URL.createObjectURL(new Blob([DJ_WORKLET_CODE], { type: 'application/javascript' }));
            try {
                await audioCtx.audioWorklet.addModule(blobUrl);
            } finally {
                URL.revokeObjectURL(blobUrl);
            }

            workletNode = new AudioWorkletNode(audioCtx, 'dj-loopback-processor', {
                numberOfInputs: 0,
                numberOfOutputs: 1,
                outputChannelCount: [2],
            });
            compressorNode = audioCtx.createDynamicsCompressor();
            compressorNode.threshold.value = -3;
            compressorNode.knee.value = 6;
            compressorNode.ratio.value = 12;
            compressorNode.attack.value = 0.003;
            compressorNode.release.value = 0.15;
            const dest = audioCtx.createMediaStreamDestination();
            workletNode.connect(compressorNode);
            compressorNode.connect(dest);

            unsubAudio = window.electronAPI.onDjLoopbackAudio((chunk: Uint8Array) => {
                if (!workletNode) return;
                const alignedBytes = Math.floor(chunk.byteLength / 8) * 8;
                if (alignedBytes <= 0) return;
                const copy = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + alignedBytes);
                const f32 = new Float32Array(copy);
                workletNode.port.postMessage(f32, [f32.buffer]);
            });

            unsubEnded = window.electronAPI.onDjLoopbackEnded(() => {
                console.warn('🎧 Hedef DJ uygulaması kapandı, DJ yayını durduruluyor.');
                stopDjAudio();
                setDjError('Seçilen uygulama kapandığı için DJ yayını sonlandırıldı.');
                onEnded?.();
            });

            const res = await window.electronAPI.startDjLoopback(app.pid);
            if (!res.success || dest.stream.getAudioTracks().length === 0) {
                throw new Error(res.error || 'Uygulama sesi yakalanamadı');
            }

            cleanupRef.current = teardown;
            streamRef.current = dest.stream;
            setDjStream(dest.stream);
            setActiveApp(app);
            setIsDjActive(true);
            return dest.stream;
        } catch (err: any) {
            console.error('❌ DJ Audio başlatılamadı:', err);
            teardown();
            setDjError(err?.message || 'Uygulama sesi başlatılamadı');
            return null;
        }
    }, [stopDjAudio]);

    useEffect(() => {
        return () => {
            if (cleanupRef.current) {
                cleanupRef.current();
                cleanupRef.current = null;
            }
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(t => t.stop());
                streamRef.current = null;
            }
        };
    }, []);

    return {
        isDjActive,
        djStream,
        activeApp,
        availableApps,
        isLoadingApps,
        djError,
        refreshApps,
        startDjAudio,
        stopDjAudio,
    };
}
