import { useEffect, useState, useRef } from 'react';

interface UseSpeakingMapParams {
    enabled?: boolean;
    localUserId: string;
    localSocketId: string | null;
    localIsSpeaking: boolean;
    consumers: Array<{
        id: string;
        peerId: string;
        kind: string;
        stream: MediaStream;
        appData?: any;
    }>;
    peers: Array<{
        id: string;
        deviceId?: string;
        isMicMuted?: boolean;
    }>;
}

/**
 * Odadaki tüm katılımcıların canlı konuşma (speaking) durumunu
 * hem socket ID (peer.id) hem kalıcı deviceId bazında döndürür.
 * Aktivite bileşenleri (Poker, Blackjack, İsim Şehir) bu hook'u paylaşabilir.
 */
export function useSpeakingMap({
    enabled = true,
    localUserId,
    localSocketId,
    localIsSpeaking,
    consumers,
    peers,
}: UseSpeakingMapParams): Record<string, boolean> {
    const [remoteSpeaking, setRemoteSpeaking] = useState<Record<string, boolean>>({});
    const audioCtxRef = useRef<AudioContext | null>(null);

    const voiceConsumers = consumers.filter(
        (c) => c.kind === 'audio' && !c.appData?.isScreen && !c.appData?.isDjMusic && !c.appData?.isBot,
    );
    const consumerKey = enabled ? voiceConsumers.map((c) => `${c.peerId}:${c.stream?.id || ''}`).join('|') : '';

    useEffect(() => {
        if (!enabled || voiceConsumers.length === 0) {
            setRemoteSpeaking({});
            return;
        }

        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;

        let ctx: AudioContext | null = null;
        try {
            ctx = new AudioContextClass();
            audioCtxRef.current = ctx;
        } catch {
            return;
        }

        const analysers: Array<{ peerId: string; analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }> = [];
        const sources: MediaStreamAudioSourceNode[] = [];

        for (const c of voiceConsumers) {
            if (!c.stream || c.stream.getAudioTracks().length === 0) continue;
            try {
                const src = ctx.createMediaStreamSource(c.stream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 256;
                analyser.smoothingTimeConstant = 0.5;
                src.connect(analyser);
                sources.push(src);
                analysers.push({
                    peerId: c.peerId,
                    analyser,
                    data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
                });
            } catch {
                // Kapalı veya geçersiz stream atlanır
            }
        }

        if (analysers.length === 0) {
            try { ctx.close(); } catch { }
            return;
        }

        const interval = setInterval(() => {
            if (ctx && ctx.state === 'suspended') {
                ctx.resume().catch(() => { });
            }
            const next: Record<string, boolean> = {};
            for (const entry of analysers) {
                entry.analyser.getByteFrequencyData(entry.data);
                let sum = 0;
                for (let i = 0; i < entry.data.length; i++) {
                    sum += entry.data[i];
                }
                const avg = sum / entry.data.length;
                if (avg > 12) {
                    next[entry.peerId] = true;
                }
            }
            setRemoteSpeaking((prev) => {
                const prevKeys = Object.keys(prev);
                const nextKeys = Object.keys(next);
                if (prevKeys.length === nextKeys.length && nextKeys.every((k) => prev[k] === next[k])) {
                    return prev;
                }
                return next;
            });
        }, 120);

        return () => {
            clearInterval(interval);
            sources.forEach((s) => {
                try { s.disconnect(); } catch { }
            });
            try { ctx?.close(); } catch { }
            audioCtxRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consumerKey]);

    const result: Record<string, boolean> = {};

    if (localIsSpeaking) {
        result[localUserId] = true;
        if (localSocketId) result[localSocketId] = true;
    }

    for (const peer of peers) {
        const speaking = Boolean(remoteSpeaking[peer.id]) && !peer.isMicMuted;
        if (speaking) {
            result[peer.id] = true;
            if (peer.deviceId) result[peer.deviceId] = true;
        }
    }

    return result;
}
