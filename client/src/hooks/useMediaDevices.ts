/**
 * useMediaDevices Hook
 * ====================
 * 
 * Bu hook, kullanıcının kamera ve mikrofonuna erişimi yönetir.
 * 
 * navigator.mediaDevices.getUserMedia() API'sini kullanarak
 * medya cihazlarına erişim sağlar.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { openPreferredAudioStream, openPreferredVideoStream, savePreferredDevice } from '../utils/deviceStorage';

interface MediaDeviceInfo {
    deviceId: string;
    label: string;
    kind: 'audioinput' | 'audiooutput' | 'videoinput';
}

interface UseMediaDevicesReturn {
    // State
    localStream: MediaStream | null;
    videoEnabled: boolean;
    audioEnabled: boolean;
    devices: {
        cameras: MediaDeviceInfo[];
        microphones: MediaDeviceInfo[];
        speakers: MediaDeviceInfo[];
    };

    // Metodlar
    startMedia: (constraints?: MediaStreamConstraints) => Promise<MediaStream | null>;
    startAudio: (preferredDeviceId?: string) => Promise<MediaStream | null>;
    stopMedia: () => void;
    toggleVideo: () => void;
    toggleAudio: () => void;
    getDevices: () => Promise<void>;
    changeAudioInput: (deviceId: string) => Promise<MediaStreamTrack | null>;
    changeVideoInput: (deviceId: string) => Promise<MediaStreamTrack | null>;
}

export function useMediaDevices(): UseMediaDevicesReturn {
    const streamRef = useRef<MediaStream | null>(null);
    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [videoEnabled, setVideoEnabled] = useState(false);
    const [audioEnabled, setAudioEnabled] = useState(false);
    const audioEnabledRef = useRef(false);
    useEffect(() => {
        audioEnabledRef.current = audioEnabled;
    }, [audioEnabled]);
    const [devices, setDevices] = useState<{
        cameras: MediaDeviceInfo[];
        microphones: MediaDeviceInfo[];
        speakers: MediaDeviceInfo[];
    }>({
        cameras: [],
        microphones: [],
        speakers: [],
    });

    /**
     * Mevcut cihazları listele
     */
    const getDevices = useCallback(async () => {
        try {
            // Önce izin almak için geçici bir stream oluştur (Ayrı ayrı dene)
            // (izin verilmeden cihaz isimleri gizli kalır)

            try {
                const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                audioStream.getTracks().forEach(track => track.stop());
            } catch (e) {
                console.warn('Mikrofon izni alınamadı (useMediaDevices):', e);
            }

            try {
                const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
                videoStream.getTracks().forEach(track => track.stop());
            } catch (e) {
                console.warn('Kamera izni alınamadı (useMediaDevices):', e);
            }

            // Şimdi cihazları listele
            const deviceList = await navigator.mediaDevices.enumerateDevices();

            const cameras: MediaDeviceInfo[] = [];
            const microphones: MediaDeviceInfo[] = [];
            const speakers: MediaDeviceInfo[] = [];

            deviceList.forEach(device => {
                const info: MediaDeviceInfo = {
                    deviceId: device.deviceId,
                    label: device.label || `${device.kind} ${device.deviceId.slice(0, 5)}`,
                    kind: device.kind as MediaDeviceInfo['kind'],
                };

                switch (device.kind) {
                    case 'videoinput':
                        cameras.push(info);
                        break;
                    case 'audioinput':
                        microphones.push(info);
                        break;
                    case 'audiooutput':
                        speakers.push(info);
                        break;
                }
            });

            setDevices({ cameras, microphones, speakers });
            console.log('📷 Kameralar:', cameras);
            console.log('🎤 Mikrofonlar:', microphones);
            console.log('🔊 Hoparlörler:', speakers);
        } catch (error) {
            console.error('❌ Cihazlar listelenemedi:', error);
        }
    }, []);

    /**
     * Kamera ve mikrofonu başlat
     */
    const startMedia = useCallback(async (
        constraints: MediaStreamConstraints = {
            video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 },
            },
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                sampleRate: 48000,          // Yüksek kalite ses
                channelCount: 2,             // Stereo
            },
        }
    ): Promise<MediaStream | null> => {
        try {
            console.log('📹 Medya başlatılıyor...');

            const stream = await navigator.mediaDevices.getUserMedia(constraints);

            streamRef.current = stream;
            setLocalStream(stream);

            // Video track var mı?
            const videoTrack = stream.getVideoTracks()[0];
            setVideoEnabled(videoTrack?.enabled ?? false);

            // Audio track var mı?
            const audioTrack = stream.getAudioTracks()[0];
            const enabled = audioTrack?.enabled ?? false;
            audioEnabledRef.current = enabled;
            setAudioEnabled(enabled);

            console.log('✅ Medya başlatıldı!');
            console.log('📹 Video:', videoTrack?.label);
            console.log('🎤 Ses:', audioTrack?.label);

            return stream;
        } catch (error) {
            console.error('❌ Medya erişim hatası:', error);

            // Kullanıcıya anlaşılır hata mesajı
            if (error instanceof DOMException) {
                switch (error.name) {
                    case 'NotAllowedError':
                        alert('Kamera/mikrofon izni reddedildi. Lütfen tarayıcı ayarlarından izin verin.');
                        break;
                    case 'NotFoundError':
                        alert('Kamera veya mikrofon bulunamadı.');
                        break;
                    case 'OverconstrainedError':
                        alert('İstenen kamera/mikrofon ayarları desteklenmiyor.');
                        break;
                    default:
                        alert(`Medya hatası: ${error.message}`);
                }
            }

            return null;
        }
    }, []);

    /**
     * Tercih edilen mikrofonla ses yakalamayı başlat (exact + etiket yedekli)
     */
    const startAudio = useCallback(async (preferredDeviceId?: string): Promise<MediaStream | null> => {
        try {
            const stream = await openPreferredAudioStream(preferredDeviceId);

            streamRef.current = stream;
            setLocalStream(stream);
            setVideoEnabled(false);

            const audioTrack = stream.getAudioTracks()[0];
            const enabled = audioTrack?.enabled ?? false;
            audioEnabledRef.current = enabled;
            setAudioEnabled(enabled);

            console.log('🎤 Aktif Mikrofon:', audioTrack?.label, audioTrack?.getSettings?.().deviceId);
            return stream;
        } catch (error) {
            console.error('❌ Mikrofon başlatılamadı:', error);
            if (error instanceof DOMException) {
                switch (error.name) {
                    case 'NotAllowedError':
                        alert('Mikrofon izni reddedildi. Lütfen sistem/uygulama ayarlarından izin verin.');
                        break;
                    case 'NotFoundError':
                        alert('Mikrofon bulunamadı.');
                        break;
                    default:
                        alert(`Mikrofon hatası: ${error.message}`);
                }
            }
            return null;
        }
    }, []);

    /**
     * Medyayı durdur
     */
    const stopMedia = useCallback(() => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => {
                track.stop();
                console.log(`🛑 Track durduruldu: ${track.kind}`);
            });
            streamRef.current = null;
            setLocalStream(null);
            setVideoEnabled(false);
            audioEnabledRef.current = false;
            setAudioEnabled(false);
        }
    }, []);

    /**
     * Videoyu aç/kapat
     */
    const toggleVideo = useCallback(() => {
        if (streamRef.current) {
            const videoTrack = streamRef.current.getVideoTracks()[0];
            if (videoTrack) {
                videoTrack.enabled = !videoTrack.enabled;
                setVideoEnabled(videoTrack.enabled);
                console.log(`📹 Video: ${videoTrack.enabled ? 'açık' : 'kapalı'}`);
            }
        }
    }, []);

    /**
     * Sesi aç/kapat
     */
    const toggleAudio = useCallback(() => {
        if (streamRef.current) {
            const audioTrack = streamRef.current.getAudioTracks()[0];
            if (audioTrack) {
                // VAD (Voice Activity Detection) track.enabled'i değiştirebildiği için
                // track.enabled'a güvenemeyiz. Logical state'i (audioEnabledRef) baz alıyoruz.
                const newState = !audioEnabledRef.current;

                audioTrack.enabled = newState;
                audioEnabledRef.current = newState;
                setAudioEnabled(newState);
                console.log(`🎤 Ses: ${newState ? 'açık' : 'kapalı'} (Logical)`);
            }
        }
    }, []);

    // Cleanup: Component unmount olduğunda medyayı durdur
    useEffect(() => {
        return () => {
            stopMedia();
        };
    }, [stopMedia]);

    return {
        localStream,
        videoEnabled,
        audioEnabled,
        devices,
        startMedia,
        startAudio,
        stopMedia,
        toggleVideo,
        toggleAudio,
        getDevices,
        changeAudioInput: async (deviceId: string): Promise<MediaStreamTrack | null> => {
            if (deviceId) {
                savePreferredDevice('mic', deviceId);
            }
            const currentStream = streamRef.current;
            if (!currentStream) return null;

            const existingTrack = currentStream.getAudioTracks()[0];
            if (
                existingTrack &&
                existingTrack.readyState === 'live' &&
                deviceId &&
                existingTrack.getSettings?.().deviceId === deviceId
            ) {
                return existingTrack;
            }

            try {
                const newAudioStream = await openPreferredAudioStream(deviceId || undefined);

                const newAudioTrack = newAudioStream.getAudioTracks()[0] || null;
                if (!newAudioTrack) return null;

                newAudioTrack.enabled = audioEnabledRef.current;

                // Eski audio track'lerini durdur ve çıkar (video track'e dokunma)
                currentStream.getAudioTracks().forEach((t) => {
                    t.stop();
                    currentStream.removeTrack(t);
                });

                currentStream.addTrack(newAudioTrack);
                const updatedStream = new MediaStream(currentStream.getTracks());
                streamRef.current = updatedStream;
                setLocalStream(updatedStream);

                console.log('🎤 Mikrofon değiştirildi:', newAudioTrack.label, newAudioTrack.getSettings?.().deviceId);
                return newAudioTrack;
            } catch (err) {
                console.error('❌ Mikrofon değiştirilemedi:', err);
                return null;
            }
        },
        changeVideoInput: async (deviceId: string): Promise<MediaStreamTrack | null> => {
            if (deviceId) {
                savePreferredDevice('camera', deviceId);
            }
            const currentStream = streamRef.current;
            if (!currentStream) return null;

            const existingVideoTracks = currentStream.getVideoTracks();
            if (existingVideoTracks.length === 0) {
                // Kamera şu an kapalı; tercih kaydedildi, açılınca kullanılacak
                return null;
            }

            try {
                const newVideoStream = await openPreferredVideoStream(deviceId || undefined);

                const newVideoTrack = newVideoStream.getVideoTracks()[0] || null;
                if (!newVideoTrack) return null;

                existingVideoTracks.forEach((t) => {
                    t.stop();
                    currentStream.removeTrack(t);
                });

                currentStream.addTrack(newVideoTrack);
                const updatedStream = new MediaStream(currentStream.getTracks());
                streamRef.current = updatedStream;
                setLocalStream(updatedStream);

                console.log('📹 Kamera değiştirildi:', newVideoTrack.label);
                return newVideoTrack;
            } catch (err) {
                console.error('❌ Kamera değiştirilemedi:', err);
                return null;
            }
        }
    };
}
