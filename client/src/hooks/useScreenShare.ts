/**
 * useScreenShare Hook
 * ====================
 * 
 * Bu hook, Electron'un desktopCapturer API'sini kullanarak
 * ekran paylaşımını yönetir.
 * 
 * Ekran Paylaşımı Nasıl Çalışır?
 * ------------------------------
 * 1. Electron'dan mevcut ekranları/pencereleri listele
 * 2. Kullanıcı hangi ekranı paylaşacağını seçsin
 * 3. Seçilen kaynaktan MediaStream al
 * 4. Bu stream'i ayrı bir Producer olarak sunucuya gönder
 * 
 * Neden Normal Kameradan Farklı?
 * ------------------------------
 * - Ekran paylaşımı için farklı codec ayarları kullanırız
 * - Text/kod paylaşımı için çözünürlük önemli (frame rate değil)
 * - Oyun paylaşımı için frame rate önemli (çözünürlük değil)
 */

import { useState, useCallback, useRef, useEffect } from 'react';

// Electron'dan gelen kaynak tipi
interface DesktopSource {
    id: string;
    name: string;
    thumbnail: string; // Base64 data URL
}

interface UseScreenShareReturn {
    // State
    isSharing: boolean;
    screenStream: MediaStream | null;
    availableSources: DesktopSource[];
    selectedSourceId: string | null;

    // Metodlar
    getSources: () => Promise<DesktopSource[]>;
    startScreenShare: (sourceId: string, includeAudio?: boolean) => Promise<MediaStream | null>;
    stopScreenShare: () => void;
}

export function useScreenShare(): UseScreenShareReturn {
    const streamRef = useRef<MediaStream | null>(null);
    const loopbackCleanupRef = useRef<(() => void) | null>(null);
    const [isSharing, setIsSharing] = useState(false);
    const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
    const [availableSources, setAvailableSources] = useState<DesktopSource[]>([]);
    const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

    /**
     * Electron'dan mevcut ekran ve pencere kaynaklarını al
     */
    const getSources = useCallback(async (): Promise<DesktopSource[]> => {
        // Electron API mevcut mu kontrol et
        if (!window.electronAPI) {
            console.warn('⚠️ Electron API bulunamadı. Tarayıcıda ekran paylaşımı için farklı yöntem gerekli.');

            // Tarayıcıda getDisplayMedia kullan (fallback)
            // Bu durumda sadece boş dizi döner, kullanıcı doğrudan paylaşır
            return [];
        }

        try {
            console.log('🖥️ Ekran kaynakları alınıyor...');
            const sources = await window.electronAPI.getDesktopSources();

            console.log('📋 Mevcut kaynaklar:', sources.map(s => s.name));
            setAvailableSources(sources);

            return sources;
        } catch (error) {
            console.error('❌ Ekran kaynakları alınamadı:', error);
            return [];
        }
    }, []);

    /**
     * Ekran paylaşımını başlat
     * @param sourceId - Electron'dan seçilen kaynak ID'si (veya boş string tarayıcı için)
     * @param includeAudio - Sistem sesini dahil et (Uygulama içi sesler WASAPI ile hariç tutulur)
     */
    const startScreenShare = useCallback(async (sourceId: string, includeAudio: boolean = false): Promise<MediaStream | null> => {
        try {
            console.log('🖥️ Ekran paylaşımı başlatılıyor...', { sourceId, includeAudio });

            if (loopbackCleanupRef.current) {
                loopbackCleanupRef.current();
                loopbackCleanupRef.current = null;
            }

            let stream: MediaStream;

            if (window.electronAPI && sourceId) {
                const isWindowShare = sourceId.startsWith('window:');

                console.log(`🖥️ Kaynak türü: ${isWindowShare ? 'PENCERE' : 'TAM EKRAN'}`);

                // Video'yu desktopCapturer ile al (Ses global loopback yankısı yapmasın diye buradan İSTEMİYORUZ)
                const constraints: any = {
                    video: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: sourceId,
                            minWidth: 1280,
                            maxWidth: 1920,
                            minHeight: 720,
                            maxHeight: 1080,
                            minFrameRate: 30,
                            maxFrameRate: 60
                        }
                    }
                };

                stream = await navigator.mediaDevices.getUserMedia(constraints);

                // İstenirse Windows Process-Excluded WASAPI loopback üzerinden stereo sistem sesi ekle
                if (includeAudio && window.electronAPI.platform === 'win32') {
                    let audioCtx: AudioContext | null = null;
                    let unsubAudio: (() => void) | null = null;
                    let workletNode: AudioWorkletNode | null = null;
                    try {
                        audioCtx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
                        await audioCtx.resume();

                        const workletCode = `
class ProcessLoopbackProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.cap = 48000;
        this.left = new Float32Array(this.cap);
        this.right = new Float32Array(this.cap);
        this.writePos = 0;
        this.readPos = 0;
        this.available = 0;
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
            if (this.available > 7200) {
                const drop = this.available - 2400;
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
        for (let i = 0; i < n; i++) {
            if (this.available > 0) {
                outL[i] = this.left[this.readPos];
                outR[i] = this.right[this.readPos];
                this.readPos = (this.readPos + 1) % this.cap;
                this.available--;
            } else {
                outL[i] = 0;
                outR[i] = 0;
            }
        }
        return true;
    }
}
registerProcessor('process-loopback-processor', ProcessLoopbackProcessor);
`;
                        const blobUrl = URL.createObjectURL(new Blob([workletCode], { type: 'application/javascript' }));
                        try {
                            await audioCtx.audioWorklet.addModule(blobUrl);
                        } finally {
                            URL.revokeObjectURL(blobUrl);
                        }

                        workletNode = new AudioWorkletNode(audioCtx, 'process-loopback-processor', {
                            numberOfInputs: 0,
                            numberOfOutputs: 1,
                            outputChannelCount: [2],
                        });
                        const dest = audioCtx.createMediaStreamDestination();
                        workletNode.connect(dest);

                        unsubAudio = window.electronAPI.onProcessLoopbackAudio((chunk: Uint8Array) => {
                            if (!workletNode) return;
                            const alignedBytes = Math.floor(chunk.byteLength / 8) * 8;
                            if (alignedBytes <= 0) return;
                            const copy = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + alignedBytes);
                            const f32 = new Float32Array(copy);
                            workletNode.port.postMessage(f32, [f32.buffer]);
                        });

                        const res = await window.electronAPI.startProcessLoopback();
                        if (res.success) {
                            const loopbackTrack = dest.stream.getAudioTracks()[0];
                            if (loopbackTrack) {
                                stream.addTrack(loopbackTrack);
                            }
                            const capturedCtx = audioCtx;
                            const capturedUnsub = unsubAudio;
                            const capturedNode = workletNode;
                            loopbackCleanupRef.current = () => {
                                if (capturedUnsub) capturedUnsub();
                                try { capturedNode.disconnect(); } catch { }
                                try { capturedCtx.close(); } catch { }
                                window.electronAPI?.stopProcessLoopback().catch(() => { });
                            };
                            console.log('✅ Self-excluded sistem sesi ekran paylaşımına eklendi');
                        } else {
                            console.warn('⚠️ Sistem sesi başlatılamadı (yalnızca görüntü paylaşılacak):', res.error);
                            if (unsubAudio) unsubAudio();
                            try { workletNode.disconnect(); } catch { }
                            try { audioCtx.close(); } catch { }
                        }
                    } catch (audioErr) {
                        console.warn('⚠️ Ekran paylaşımı ses kurulumu başarısız:', audioErr);
                        if (unsubAudio) unsubAudio();
                        try { workletNode?.disconnect(); } catch { }
                        try { audioCtx?.close(); } catch { }
                    }
                }
            } else {
                // Tarayıcıda - getDisplayMedia kullan (sistem dialog açılır)
                stream = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        width: { ideal: 1920 },
                        height: { ideal: 1080 },
                        frameRate: 60, // 60 FPS
                    },
                    audio: includeAudio
                        ? ({
                            restrictOwnAudio: true,
                            echoCancellation: false,
                            noiseSuppression: false,
                            autoGainControl: false,
                        } as any)
                        : false,
                });
            }

            // Optimize for motion (spor/oyun)
            const videoTrack = stream.getVideoTracks()[0];
            if (videoTrack) {
                // @ts-ignore
                if (videoTrack.contentHint !== undefined) {
                    // @ts-ignore
                    videoTrack.contentHint = 'motion';
                }
            }

            streamRef.current = stream;
            setScreenStream(stream);
            setIsSharing(true);
            setSelectedSourceId(sourceId);

            // Kullanıcı "Paylaşımı Durdur" dediğinde
            stream.getVideoTracks()[0].onended = () => {
                console.log('🛑 Ekran paylaşımı kullanıcı tarafından durduruldu');
                stopScreenShare();
            };

            console.log('✅ Ekran paylaşımı başladı!');
            return stream;
        } catch (error) {
            console.error('❌ Ekran paylaşımı hatası:', error);

            if (error instanceof DOMException) {
                switch (error.name) {
                    case 'NotAllowedError':
                        alert('Ekran paylaşımı izni reddedildi.');
                        break;
                    case 'NotFoundError':
                        alert('Paylaşılabilir ekran bulunamadı.');
                        break;
                    default:
                        alert(`Ekran paylaşımı hatası: ${error.message}`);
                }
            }

            return null;
        }
    }, []);

    /**
     * Ekran paylaşımını durdur
     */
    const stopScreenShare = useCallback(() => {
        if (loopbackCleanupRef.current) {
            loopbackCleanupRef.current();
            loopbackCleanupRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => {
                track.stop();
                console.log('🛑 Ekran track durduruldu');
            });
            streamRef.current = null;
            setScreenStream(null);
            setIsSharing(false);
            setSelectedSourceId(null);
        }
    }, []);

    // Cleanup
    useEffect(() => {
        return () => {
            stopScreenShare();
        };
    }, [stopScreenShare]);

    // Pencere değişikliği algılama - Paylaşılan kaynak hala mevcut mu kontrol et
    useEffect(() => {
        if (!isSharing || !selectedSourceId || !window.electronAPI) {
            return;
        }

        // Sadece pencere paylaşımlarını kontrol et (screen: değil window:)
        if (!selectedSourceId.startsWith('window:')) {
            return;
        }

        const checkSourceAvailability = async () => {
            try {
                const sources = await window.electronAPI!.getDesktopSources();
                const sourceExists = sources.some(s => s.id === selectedSourceId);

                if (!sourceExists) {
                    console.log('⚠️ Paylaşılan pencere kapandı, yayın durduruluyor...');
                    stopScreenShare();
                }
            } catch (error) {
                console.error('Kaynak kontrolü hatası:', error);
            }
        };

        // Her 2 saniyede bir kontrol et
        const intervalId = setInterval(checkSourceAvailability, 2000);

        return () => {
            clearInterval(intervalId);
        };
    }, [isSharing, selectedSourceId, stopScreenShare]);

    return {
        isSharing,
        screenStream,
        availableSources,
        selectedSourceId,
        getSources,
        startScreenShare,
        stopScreenShare,
    };
}
