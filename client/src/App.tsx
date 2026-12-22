import { useRef, useEffect, useState, useCallback } from 'react';
import logo from './assets/logo.svg';
import { useSocket, useMediasoup, useMediaDevices, useScreenShare, useVoiceActivity, useQualitySettings, usePing, useDjAudio } from './hooks';
import type { AudioAppInfo } from './types/electron';
import { useAudioLevel } from './hooks/useAudioLevel';
import { ScreenSharePicker } from './components/ScreenSharePicker';
import { QualitySelector } from './components/QualitySelector';
import { Avatar } from './components/Avatar';
import { TitleBar } from './components/TitleBar';
import { PingMeter } from './components/PingMeter';
import { SettingsPanel, loadKeybinds } from './components/SettingsPanel';
import UpdateNotifier from './components/UpdateNotifier';
import { MusicPlayer } from './components/MusicPlayer';
import { ActivitiesHub, type ActivityKey, type RoomOverviewPayload } from './activities/ActivitiesHub';
import { PokerActivity } from './activities/poker/PokerActivity';
import { BlackjackActivity } from './activities/blackjack/BlackjackActivity';
import { IsimSehirActivity } from './activities/isim-sehir/IsimSehirActivity';
import { ChessActivity } from './activities/chess/ChessActivity';
import { MiniGolfActivity } from './activities/minigolf/MiniGolfActivity';
import { RouletteActivity } from './activities/roulette/RouletteActivity';
import { UcIkiBirActivity } from './activities/uc-iki-bir/UcIkiBirActivity';
import { useSpeakingMap } from './activities/shared/useSpeakingMap';
import {
    playMuteSound,
    playUnmuteSound,
    playDeafenSound,
    playUndeafenSound,
    playJoinSound,
    playLeaveSound,
    playChatSound,
    playDisconnectSound,
    playReconnectSound,
    setSoundOutputDevice,
    getChatVolume,
    setChatVolume,
} from './utils/sounds';
import { resolvePreferredDeviceId, openPreferredVideoStream, getStoredNumber } from './utils/deviceStorage';
import EmojiPicker, { EmojiClickData, Theme, EmojiStyle } from 'emoji-picker-react';
import { LinkifiedText } from './components/LinkifiedText';
import {
    MicIcon,
    MicOffIcon,
    HeadphonessIcon,
    HeadphonesOffIcon,
    VideoIcon,
    PaperclipIcon,
    HomeIcon,
    DoorIcon,
    WrenchIcon,
    FilmIcon,
    SettingsIcon,
    MonitorIcon,
    CameraIcon,
    CameraOffIcon,
    PhoneOffIcon,
    SendIcon,
    SmileIcon,
    ChatIcon,
    MusicIcon,
    UserIcon,
    LockIcon,
    ExternalLinkIcon,
    VolumeIcon,
    VolumeMuteIcon,
} from './components/Icons';
import { mapDomCodeToUiohook } from './utils/keymapping';
import { getUserColor } from './utils/colors'; // Import color utility
import './styles/App.css';

/**
 * Ana Uygulama Bileşeni (Global Keybinds Eklendi)
 * ================================================
 * 
 * 1. Socket.io ile sunucuya bağlan
 * 2. mediasoup Device'ı yükle
 * 3. Transport'ları oluştur
 * 4. Kamera/mikrofon produce et
 * 5. Diğer kullanıcıları consume et
 * 6. Ekran paylaşımı (YENİ!)
 */
function App() {
    const [username, setUsername] = useState('');
    const [roomPassword, setRoomPassword] = useState('');
    const [selectedRoom, setSelectedRoom] = useState<'main' | 'side' | 'dev'>('main'); // Oda seçimi
    const [joiningStatus, setJoiningStatus] = useState<'idle' | 'connecting' | 'joined'>('idle');
    const isJoined = joiningStatus === 'joined'; // Derived state for backward compatibility
    const lastPasswordRef = useRef<string>(''); // Son başarılı şifreyi sakla

    // Cihaz UUID - ilk açılışta üretilir, her oturumda aynı kalır
    const [deviceId] = useState<string>(() => {
        let id = localStorage.getItem('demirkiran-device-id');
        if (!id) {
            id = crypto.randomUUID();
            localStorage.setItem('demirkiran-device-id', id);
        }
        return id;
    });
    const [showSettings, setShowSettings] = useState(false);
    const [showScreenPicker, setShowScreenPicker] = useState(false);
    const [isDeafened, setIsDeafened] = useState(false); // Restore isDeafened
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [chatMessages, setChatMessages] = useState<Array<{
        id: string;
        senderId: string;
        senderName: string;
        message: string;
        file?: { name: string; type: string; data: string }; // File payload
        timestamp: string;
    }>>([]);

    const [rememberMe, setRememberMe] = useState(false); // Yeni Remember Me state

    // Mount anında localStorage'dan verileri çek
    useEffect(() => {
        const savedUsername = localStorage.getItem('savedUsername');
        const savedRoomPassword = localStorage.getItem('savedRoomPassword');

        if (savedUsername) {
            setUsername(savedUsername);
            setRememberMe(true);
        }

        if (savedRoomPassword) {
            setRoomPassword(savedRoomPassword);
        }
    }, []);

    // Kullanıcı Ses Seviyeleri (0-100) - peerId -> volume
    const [userVolumes, setUserVolumes] = useState<Record<string, number>>({});
    // Aktif Hoparlör ID (varsayılanı üzerine yazma, sadece kayıtlı varsa yükle)
    const [activeSpeakerId, setActiveSpeakerId] = useState<string>(() => {
        return localStorage.getItem('demirkiran-active-speaker') || '';
    });
    const [speakerVolume, setSpeakerVolume] = useState<number>(() => getStoredNumber('demirkiran-speaker-volume', 100));
    const [chatVolume, setChatVolumeState] = useState<number>(() => getChatVolume());

    // Hoparlör değiştiğinde ses motoruna uygula
    useEffect(() => {
        if (activeSpeakerId) {
            setSoundOutputDevice(activeSpeakerId);
        }
    }, [activeSpeakerId]);

    // Uygulama açılışında ve cihaz tak/çıkar anında kayıtlı hoparlörü ID/label ile geri çöz
    useEffect(() => {
        const resolveAudioOutput = async () => {
            try {
                const hasSavedSpeaker = Boolean(
                    localStorage.getItem('demirkiran-active-speaker') ||
                    localStorage.getItem('demirkiran-active-speaker-label')
                );
                if (!hasSavedSpeaker) return;

                const devices = await navigator.mediaDevices.enumerateDevices();
                const speakers = devices
                    .filter(d => d.kind === 'audiooutput')
                    .map(d => ({ deviceId: d.deviceId, label: d.label || '' }));

                const resolved = resolvePreferredDeviceId(speakers, 'speaker');
                if (resolved) {
                    setActiveSpeakerId(resolved);
                    setSoundOutputDevice(resolved);
                }
            } catch (e) {
                console.warn('Kayıtlı hoparlör çözülemedi:', e);
            }
        };

        resolveAudioOutput();
        navigator.mediaDevices?.addEventListener('devicechange', resolveAudioOutput);
        return () => {
            navigator.mediaDevices?.removeEventListener('devicechange', resolveAudioOutput);
        };
    }, []);
    // Kamera durumu (local state - useMediaDevices'tan bağımsız)
    const [cameraOn, setCameraOn] = useState(false);

    // Context Menu State (Sağ Tık Menüsü)
    const [contextMenu, setContextMenu] = useState<{ x: number, y: number, peerId: string } | null>(null);

    // Menü dışına tıklanınca kapat
    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        document.addEventListener('click', handleClick);
        return () => document.removeEventListener('click', handleClick);
    }, []);

    // Oda Değiştirme Fonksiyonu
    const handleSwitchRoom = async (targetRoom: 'main' | 'side' | 'dev') => {
        // Zaten o odadaysak ve bağlıysak işlem yapma
        if (targetRoom === selectedRoom && joiningStatus === 'joined') return;

        console.log(`🔄 Odaya geçiş hazırlanıyor: ${targetRoom}`);

        // Eğer zaten bir odada ise: otomatik geçiş yap
        if (joiningStatus === 'joined' && lastPasswordRef.current) {
            const savedPassword = lastPasswordRef.current;

            // Mevcut bağlantıyı temizle
            closeAll();
            setAvailableScreenShares([]);
            setScreenAudioMap({});
            setActiveActivity(null);
            stopMedia();
            stopScreenShare();
            setJoiningStatus('connecting'); // Loading göster, login ekranını değil

            // Yeni odaya otomatik katıl
            setSelectedRoom(targetRoom);

            // Küçük bir gecikme ile yeni odaya katıl (state güncellemesi için)
            setTimeout(() => {
                handleJoinRoom(targetRoom, savedPassword);
            }, 100);
            return;
        }

        // 1. Hedef odayı seç
        setSelectedRoom(targetRoom);

        // 2. Mevcut bağlantıyı kopar ve Login ekranına dön
        if (joiningStatus !== 'idle') {
            closeAll();
            setAvailableScreenShares([]);
            setScreenAudioMap({});
            stopMedia();
            stopScreenShare();
            setJoiningStatus('idle');
        }

        // 3. Şifre alanını temizle
        setRoomPassword('');
    };



    // Video elementleri için ref
    const localVideoRef = useRef<HTMLVideoElement>(null);
    const screenVideoRef = useRef<HTMLVideoElement>(null);
    // Chat auto-scroll için ref
    const chatEndRef = useRef<HTMLDivElement>(null);

    // Custom Hooks
    const { isConnected, clientId, request, emit, onChatMessage, peers, fetchPeers, registrationLostTick, socket, sendStatusUpdate } = useSocket();
    const {
        localStream,
        audioEnabled,
        startAudio,
        stopMedia,
        toggleAudio,
        changeAudioInput,
        changeVideoInput
    } = useMediaDevices();

    const {
        consumers,
        producers,
        sendTransportState,
        recvTransportState,
        loadDevice,
        createTransports,
        produceVideo,
        produceAudio,
        consumeAll,
        consumeProducer,
        closeProducer,
        removeConsumerByProducerId,
        replaceTrack,
        closeAll,
    } = useMediasoup({ request });

    const {
        isSharing,
        screenStream,
        availableSources,
        getSources,
        startScreenShare,
        stopScreenShare,
    } = useScreenShare();

    const {
        isDjActive,
        activeApp: activeDjApp,
        availableApps: availableDjApps,
        isLoadingApps: isLoadingDjApps,
        djError,
        refreshApps: refreshDjApps,
        startDjAudio,
        stopDjAudio,
    } = useDjAudio();

    const djAudioProducerIdRef = useRef<string | null>(null);
    const [djVolume, setDjVolume] = useState<number>(() => {
        const raw = localStorage.getItem('demirkiran-dj-volume');
        if (raw === null) return 100;
        const v = Number(raw);
        return Number.isFinite(v) ? Math.max(0, Math.min(200, v)) : 100;
    });
    const [djMuted, setDjMuted] = useState<boolean>(false);

    const handleDjVolumeChange = useCallback((vol: number, muted: boolean) => {
        const v = Math.max(0, Math.min(200, Math.round(vol)));
        setDjVolume(v);
        setDjMuted(muted);
        try {
            localStorage.setItem('demirkiran-dj-volume', String(v));
        } catch { }
    }, []);

    // Local Screen Share Preview State (Echo Prevention)
    const [showLocalScreenPreview, setShowLocalScreenPreview] = useState(false);

    // Reset preview when sharing starts/stops
    useEffect(() => {
        if (isSharing) {
            setShowLocalScreenPreview(false);
        }
    }, [isSharing]);

    // VAD (Voice Activity Detection) - Eşik değeri localStorage'dan
    const [micThreshold, setMicThreshold] = useState(() => {
        const saved = localStorage.getItem('demirkiran-mic-threshold');
        return saved ? Number(saved) : 10;
    });

    // VAD için Stream Cloning (Deadlock'ı önlemek için)
    // Ana stream mute olduğunda VAD çalışmaya devam etmeli
    const [vadStream, setVadStream] = useState<MediaStream | null>(null);

    useEffect(() => {
        if (localStream) {
            try {
                // Sadece Audio track'i kopyala
                const audioTrack = localStream.getAudioTracks()[0];
                if (audioTrack) {
                    const clonedStream = localStream.clone();
                    setVadStream(clonedStream);
                    console.log('🎤 VAD Stream oluşturuldu (Cloned)');
                    return () => {
                        clonedStream.getTracks().forEach(t => t.stop());
                    };
                }
            } catch (e) {
                console.error('VAD Stream kopyalanamadı:', e);
            }
        } else {
            setVadStream(null);
        }
    }, [localStream]);

    const { isSpeaking: vadIsSpeaking } = useVoiceActivity({
        stream: vadStream, // Clone kullan ki ana track mute olunca VAD ölmesin
        threshold: micThreshold
    });

    // UI ve Noise Gate için mantık:
    // UI (Yeşil ışık): Sadece mikrofon AÇIKSA ve konuşuyorsa yanmalı.
    const isSpeaking = vadIsSpeaking && audioEnabled;

    // Aktivite Modülleri (Oyunlar Hub + 5 Oyun) — sesli sohbetten bağımsız sahne değiştirici
    const [activeActivity, setActiveActivity] = useState<'hub' | ActivityKey | null>(null);
    const [roomOverview, setRoomOverview] = useState<RoomOverviewPayload | null>(null);

    const speakingMap = useSpeakingMap({
        enabled: activeActivity !== null && activeActivity !== 'hub',
        localUserId: deviceId,
        localSocketId: clientId,
        localIsSpeaking: isSpeaking,
        consumers,
        peers,
    });

    useEffect(() => {
        if (!socket || !isConnected) {
            setRoomOverview(null);
            return;
        }
        const handleOverview = (payload: RoomOverviewPayload) => {
            if (payload && payload.roomId === selectedRoom) {
                setRoomOverview(payload);
            }
        };
        socket.on('activities:overview', handleOverview);
        socket.emit('activities:get-overview', { roomId: selectedRoom }, (res: RoomOverviewPayload) => {
            if (res && res.roomId === selectedRoom) {
                setRoomOverview(res);
            }
        });
        return () => {
            socket.off('activities:overview', handleOverview);
        };
    }, [socket, isConnected, selectedRoom]);

    const activeGamesCount = roomOverview
        ? Object.values(roomOverview.activities || {}).filter((a) => a.active).length
        : 0;

    // Ses Kontrolü (GÜRÜLTÜ KAPISI / NOISE GATE)
    // isSpeaking ve manual mute durumuna göre ana yayını aç/kapat
    useEffect(() => {
        if (!localStream) return;
        const audioTrack = localStream.getAudioTracks()[0];
        if (!audioTrack) return;

        // Kullanıcı manuel olarak sesi açtıysa (audioEnabled = true)
        // VAD devreye girer: Konuşuyorsa aç, susuyorsa kapat.
        if (audioEnabled) {
            const shouldEnable = vadIsSpeaking; // Burada raw VAD sinyalini kullanıyoruz
            if (audioTrack.enabled !== shouldEnable) {
                audioTrack.enabled = shouldEnable;
            }
        } else {
            // Kullanıcı manuel kapattıysa, her zaman kapalı kalmalı
            if (audioTrack.enabled) {
                audioTrack.enabled = false;
            }
        }
    }, [localStream, audioEnabled, vadIsSpeaking]);

    // Kalite Ayırları
    const { currentQuality, setQuality } = useQualitySettings();

    // Ping Ölçer
    const { ping, pingStatus } = usePing();

    // Screen Share Producer ID'lerini takip et (Kapatmak için)
    const screenProducerIdRef = useRef<string | null>(null);
    const screenAudioProducerIdRef = useRef<string | null>(null);
    // Camera Producer ID (Kamerayı aç/kapa için)
    const cameraProducerIdRef = useRef<string | null>(null);

    // Ekran paylaşımı durduğunda producer'ları kapat (UI Cleanup Bug Fix)
    useEffect(() => {
        if (!isSharing) {
            if (screenProducerIdRef.current) {
                closeProducer(screenProducerIdRef.current);
                screenProducerIdRef.current = null;
                console.log('🛑 Ekran video producer kapatıldı');
            }
            if (screenAudioProducerIdRef.current) {
                closeProducer(screenAudioProducerIdRef.current);
                screenAudioProducerIdRef.current = null;
                console.log('🛑 Ekran audio producer kapatıldı');
            }
        }
    }, [isSharing]); // isSharing false olduğunda çalışır

    // Electron API kontrolü
    const [isElectron, setIsElectron] = useState(false);
    const [loginError, setLoginError] = useState<string | null>(null);

    useEffect(() => {
        setIsElectron(typeof window !== 'undefined' && 'electronAPI' in window);
    }, []);

    // Local video'yu video elementine bağla ve Mediasoup track senkronizasyonu
    useEffect(() => {
        if (localVideoRef.current && localStream) {
            localVideoRef.current.srcObject = localStream;
        }

        // Mediasoup Producer'larını güncelle (Mikrofon/Kamera değişince)
        if (localStream && isJoined) {
            const audioTrack = localStream.getAudioTracks()[0];
            const videoTrack = localStream.getVideoTracks()[0];

            // Sadece mikrofon ve kamera producer'larını bul (ekran paylaşımı ve DJ hariç)
            const audioProducer = producers.find(p => p.kind === 'audio' && !p.producer.appData?.isScreen && !p.producer.appData?.isDjMusic);
            const videoProducer = producers.find(p => p.kind === 'video' && !p.producer.appData?.isScreen);

            if (audioTrack) {
                if (audioProducer && audioProducer.producer.track !== audioTrack) {
                    console.log('🎤 Yeni ses track\'i algılandı, producer güncelleniyor...');
                    replaceTrack(audioProducer.id, audioTrack).catch(console.error);
                } else if (!audioProducer) {
                    console.log('🎤 Audio producer eksikti, yeniden oluşturuluyor...');
                    produceAudio(audioTrack).catch(console.error);
                }
            }

            if (videoTrack && videoProducer && videoProducer.producer.track !== videoTrack) {
                console.log('📹 Yeni video track\'i algılandı, producer güncelleniyor...');
                replaceTrack(videoProducer.id, videoTrack).catch(console.error);
            }
        }
    }, [localStream, producers, isJoined, replaceTrack, produceAudio]);

    // Kablosuz mikrofon / track beklenmedik şekilde sonlanırsa otomatik kurtar
    useEffect(() => {
        if (!localStream || !isJoined) return;
        const audioTrack = localStream.getAudioTracks()[0];
        if (!audioTrack) return;

        const handleTrackEnded = () => {
            console.warn('⚠️ Mikrofon track\'i beklenmedik şekilde sonlandı, yeniden başlatılıyor...');
            changeAudioInput('').catch(console.error);
        };

        audioTrack.addEventListener('ended', handleTrackEnded);
        return () => {
            audioTrack.removeEventListener('ended', handleTrackEnded);
        };
    }, [localStream, isJoined, changeAudioInput]);

    // Screen video'yu video elementine bağla
    useEffect(() => {
        if (screenVideoRef.current && screenStream) {
            screenVideoRef.current.srcObject = screenStream;
        }
    }, [screenStream, showLocalScreenPreview]);


    // Mikrofonu aç/kapat (sesli bildirimle)
    const handleToggleMic = useCallback(() => {
        if (localStream) {
            const audioTrack = localStream.getAudioTracks()[0];
            if (audioTrack) {
                // audioEnabled: Şu anki durum (True = Açık, False = Kapalı)
                // True ise kapatacağız -> willBeMuted = true
                const willBeMuted = audioEnabled;

                toggleAudio();

                // Sunucuya bildir
                sendStatusUpdate({ isMicMuted: willBeMuted });

                if (willBeMuted) {
                    playMuteSound();
                } else {
                    playUnmuteSound();
                }
            }
        }
    }, [localStream, toggleAudio, sendStatusUpdate, audioEnabled]);

    // Sesi kapat/aç - Deafen (sesli bildirimle)
    // Sesi kapat/aç - Deafen (sesli bildirimle)
    const handleToggleDeafen = useCallback(() => {
        const newDeafened = !isDeafened;
        setIsDeafened(newDeafened);

        // Sunucuya bildir
        sendStatusUpdate({ isDeafened: newDeafened });

        if (newDeafened) playDeafenSound();
        else playUndeafenSound();
    }, [isDeafened, sendStatusUpdate]);

    // 1. Keybind Konfigürasyonunu Main Process'e Gönder (Sadece ayarlar kapandığında veya mount olunca)
    useEffect(() => {
        if (!isElectron) return;

        const keybinds = loadKeybinds();
        if (window.electronAPI && window.electronAPI.updateGlobalKeybinds) {
            const uiohookKeybinds = {
                toggleMic: mapDomCodeToUiohook(keybinds.toggleMic),
                toggleSpeaker: mapDomCodeToUiohook(keybinds.toggleSpeaker)
            };
            window.electronAPI.updateGlobalKeybinds(uiohookKeybinds);
        }
    }, [isElectron, showSettings]); // Sadece ayarlar değişince güncelle

    // 2. Global Listener (Olayları Dinle)
    useEffect(() => {
        const keybinds = loadKeybinds();

        const handleKeyDown = (e: KeyboardEvent) => {
            if (showSettings) return;
            const target = e.target as HTMLElement;
            if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;

            if (e.code === keybinds.toggleMic) {
                if (!isElectron) {
                    e.preventDefault();
                    handleToggleMic();
                }
            } else if (e.code === keybinds.toggleSpeaker) {
                if (!isElectron) {
                    e.preventDefault();
                    handleToggleDeafen();
                }
            }
        };

        if (!isElectron) {
            window.addEventListener('keydown', handleKeyDown);
        }

        // Electron Global Listener
        let cleanupGlobal: (() => void) | undefined;
        if (window.electronAPI && window.electronAPI.onGlobalShortcutTriggered) {
            cleanupGlobal = window.electronAPI.onGlobalShortcutTriggered((action: string) => {
                console.log("Global shortcut triggered:", action); // Debug log
                // Ses efektleri handle fonksiyonlarının içinde var, çalışması lazım.
                if (action === 'toggleMic') handleToggleMic();
                if (action === 'toggleSpeaker') handleToggleDeafen();
            });
        }

        return () => {
            if (!isElectron) window.removeEventListener('keydown', handleKeyDown);
            if (cleanupGlobal) cleanupGlobal();
        };
    }, [handleToggleMic, handleToggleDeafen, showSettings, isElectron]); // Listener fonksiyonları değişirse bu hook yenilenir

    // Ekran paylaşımlarını takip etmek için state
    const [availableScreenShares, setAvailableScreenShares] = useState<{ producerId: string; peerId: string }[]>([]);
    const [screenAudioMap, setScreenAudioMap] = useState<Record<string, string>>({});

    // Yayın sesi (izleyici tarafında mikrofon sesinden bağımsız ayarlanabilir)
    const [streamVolume, setStreamVolume] = useState<number>(() => getStoredNumber('demirkiran-stream-volume', 100));
    const [isStreamMuted, setIsStreamMuted] = useState<boolean>(false);
    const prevStreamVolumeRef = useRef<number>(streamVolume > 0 ? streamVolume : 100);

    const handleStreamVolumeChange = useCallback((vol: number) => {
        const clamped = Math.max(0, Math.min(100, vol));
        setStreamVolume(clamped);
        if (clamped > 0) {
            prevStreamVolumeRef.current = clamped;
            setIsStreamMuted(false);
        }
        localStorage.setItem('demirkiran-stream-volume', String(clamped));
    }, []);

    const handleToggleStreamMute = useCallback(() => {
        if (isStreamMuted || streamVolume === 0) {
            const restored = prevStreamVolumeRef.current > 0 ? prevStreamVolumeRef.current : 100;
            setIsStreamMuted(false);
            setStreamVolume(restored);
            localStorage.setItem('demirkiran-stream-volume', String(restored));
        } else {
            prevStreamVolumeRef.current = streamVolume;
            setIsStreamMuted(true);
        }
    }, [isStreamMuted, streamVolume]);

    // Refs for socket callbacks to avoid stale state
    const consumersRef = useRef(consumers);
    useEffect(() => { consumersRef.current = consumers; }, [consumers]);

    const knownRoomPeersRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (!isJoined) {
            knownRoomPeersRef.current.clear();
            return;
        }
        const currentIds = new Set<string>();
        peers.forEach((p) => {
            const pRoom = p.roomId || 'main';
            if (p.id !== clientId && pRoom === selectedRoom) {
                currentIds.add(p.id);
            }
        });
        knownRoomPeersRef.current = currentIds;
    }, [peers, selectedRoom, clientId, isJoined]);

    const handleLeaveStream = useCallback((peerId: string, videoProducerId: string) => {
        const peerScreenConsumers = consumersRef.current.filter(
            c => c.peerId === peerId && c.appData?.isScreen
        );
        const audioCons = peerScreenConsumers.find(c => c.kind === 'audio');
        if (audioCons) {
            setScreenAudioMap(prev => ({ ...prev, [peerId]: audioCons.producerId }));
        }
        peerScreenConsumers.forEach(c => {
            socket?.emit('closeConsumer', { consumerId: c.id });
            removeConsumerByProducerId(c.producerId);
        });
        setAvailableScreenShares(prev => {
            if (prev.some(s => s.producerId === videoProducerId)) return prev;
            return [...prev, { producerId: videoProducerId, peerId }];
        });
    }, [socket, removeConsumerByProducerId]);

    // Yeni producer (stream) açıldığında
    useEffect(() => {
        if (!socket || !isJoined) return;

        const handlePeerJoined = (data: { peerId: string; username: string; roomId?: string }) => {
            const targetRoom = data.roomId || 'main';
            if (
                data.peerId !== clientId &&
                targetRoom === selectedRoomRef.current &&
                !knownRoomPeersRef.current.has(data.peerId)
            ) {
                knownRoomPeersRef.current.add(data.peerId);
                console.log('🔔 Bir kullanıcı katıldı, ses çalınıyor:', data.username);
                playJoinSound();
            }
        };

        const handlePeerLeft = (data: { peerId: string; roomId?: string }) => {
            const wasInMyRoom = data.peerId !== clientId && knownRoomPeersRef.current.has(data.peerId);
            if (wasInMyRoom) {
                knownRoomPeersRef.current.delete(data.peerId);
                console.log('👋 Odadaki kullanıcı ayrıldı, ses çalınıyor:', data.peerId);
                playLeaveSound();
            } else {
                console.debug('🔇 Odada olmayan/anonim socket ayrıldı (ses çalınmadı):', data.peerId);
            }
            consumersRef.current
                .filter(c => c.peerId === data.peerId)
                .forEach(c => removeConsumerByProducerId(c.producerId));
            setAvailableScreenShares(prev => prev.filter(p => p.peerId !== data.peerId));
            setScreenAudioMap(prev => {
                if (!(data.peerId in prev)) return prev;
                const next = { ...prev };
                delete next[data.peerId];
                return next;
            });
        };

        const handleNewProducer = async (data: { producerId: string; peerId: string; kind: string; appData?: { isScreen?: boolean; isDjMusic?: boolean; djAppTitle?: string } }) => {
            console.log('🆕 Yeni producer algılandı:', data.producerId, 'from', data.peerId, 'isScreen:', data.appData?.isScreen);
            try {
                if (data.peerId === clientId) return;

                // Ekran paylaşımı ise otomatik consume ETME
                if (data.appData?.isScreen) {
                    console.log('🖥️ Ekran paylaşımı algılandı:', data.producerId, data.kind);

                    if (data.kind === 'video') {
                        setAvailableScreenShares(prev => {
                            if (prev.find(p => p.producerId === data.producerId)) return prev;
                            return [...prev, { producerId: data.producerId, peerId: data.peerId }];
                        });
                    } else if (data.kind === 'audio') {
                        // Check if we are already consuming the video using Ref
                        const existingVideoConsumer = consumersRef.current.find(c => c.peerId === data.peerId && c.appData?.isScreen && c.kind === 'video');
                        if (existingVideoConsumer) {
                            console.log('🔊 Ekran videosu zaten izleniyor, ses otomatik consume ediliyor:', data.producerId);
                            await consumeProducer(data.producerId);
                        } else {
                            console.log('⏳ Ekran sesi beklemede:', data.producerId);
                            setScreenAudioMap(prev => ({ ...prev, [data.peerId]: data.producerId }));
                        }
                    }
                    return;
                }

                // Diğer durumlarda (Kamera/Mikrofon) otomatik consume et
                await consumeProducer(data.producerId);
            } catch (error) {
                console.error('❌ Auto-consume hatası:', error);
            }
        };

        // Producer kapandığında (Ekran paylaşımı durduğunda)
        const handleProducerClosed = (data: { producerId: string; peerId: string }) => {
            console.log('🛑 Producer kapandı sinyali alındı:', data.producerId);
            // Varsa açık consumer'ı kapat
            removeConsumerByProducerId(data.producerId);
            // Listeden çıkar
            setAvailableScreenShares(prev => prev.filter(p => p.producerId !== data.producerId));

            // Audio map'ten de temizle
            setScreenAudioMap(prev => {
                const newMap = { ...prev };
                const peerId = Object.keys(newMap).find(key => newMap[key] === data.producerId);
                if (peerId) delete newMap[peerId];
                return newMap;
            });
        };

        socket.on('peer-joined', handlePeerJoined);
        socket.on('peer-left', handlePeerLeft);
        socket.on('new-producer', handleNewProducer);
        socket.on('producer-closed', handleProducerClosed);

        return () => {
            socket.off('peer-joined', handlePeerJoined);
            socket.off('peer-left', handlePeerLeft);
            socket.off('new-producer', handleNewProducer);
            socket.off('producer-closed', handleProducerClosed);
        };
    }, [socket, clientId, isJoined, consumeProducer]);

    // Chat mesajlarını dinle - sadece odaya katıldıktan sonra
    const seenMessageIds = useRef<Set<string>>(new Set());

    useEffect(() => {
        if (!isJoined) return;

        const cleanup = onChatMessage((msg) => {
            // Status mesajlarını filtrele (eski client'lardan gelebilir)
            if (msg.message.startsWith('{') && msg.message.includes('"type":"status"')) {
                return; // Gösterme
            }

            // Duplicate kontrolü - aynı ID'li mesaj zaten gösterilmiş mi?
            if (seenMessageIds.current.has(msg.id)) {
                console.log('🔄 Duplicate mesaj engellendi:', msg.id);
                return;
            }
            seenMessageIds.current.add(msg.id);

            console.log('📨 Yeni mesaj:', msg); // Debug log for file payload
            setChatMessages((prev) => [...prev, msg]);
            if (!isDeafened) {
                playChatSound(msg.senderId === clientId);
            }
        });
        return cleanup;
    }, [onChatMessage, isJoined, clientId, isDeafened]);

    // Mesajlar değiştiğinde otomatik en alta kaydır
    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [chatMessages]);

    /**
     * Mesaj gönder
     */
    /**
     * Dosya Seçimi ve Gönderimi
     */
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isDragging, setIsDragging] = useState(false); // Dragging state

    const processFile = (file: File) => {
        // Boyut kontrolü (100MB)
        if (file.size > 100 * 1024 * 1024) {
            alert('Dosya boyutu 100MB\'dan büyük olamaz!');
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            const base64 = reader.result as string;
            emit('chat-message', {
                message: '',
                file: {
                    name: file.name,
                    type: file.type,
                    data: base64
                }
            });
        };
        reader.readAsDataURL(file);
    };

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        processFile(file);

        // Input'u temizle
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        // Sadece ana container'dan çıkınca false yap
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragging(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);

        const file = e.dataTransfer.files?.[0];
        if (file) {
            processFile(file);
        }
    };

    const handleSendMessage = (message: string) => {
        emit('chat-message', { message });
    };

    /**
     * Odaya Katıl
     */
    /**
     * Odaya Katıl
     */
    const wasJoinedOnDisconnectRef = useRef(false);
    const rejoiningRef = useRef(false);
    const isJoinedRef = useRef(isJoined);
    const selectedRoomRef = useRef(selectedRoom);
    useEffect(() => { isJoinedRef.current = isJoined; }, [isJoined]);
    useEffect(() => { selectedRoomRef.current = selectedRoom; }, [selectedRoom]);
    const [isReconnecting, setIsReconnecting] = useState(false);

    const handleJoinRoom = async (overrideRoomId?: string, overridePassword?: string) => {
        const roomIdToJoin = overrideRoomId || selectedRoom;
        const passwordToUse = overridePassword !== undefined ? overridePassword : roomPassword;

        if (!username.trim()) {
            setLoginError('Lütfen bir kullanıcı adı girin.');
            return;
        }

        if (!socket?.connected && !isConnected) {
            setLoginError('Sunucuya bağlı değil! Backend çalışıyor mu?');
            return;
        }

        setLoginError(null); // Hataları temizle

        try {
            setJoiningStatus('connecting');

            // Adım 0: Önce kimliğimizi sunucuya kaydettirelim!
            const userResponse = await request('setUsername', {
                username,
                password: passwordToUse,
                roomId: roomIdToJoin,
                deviceId
            }) as { success: boolean; error?: string };

            if (!userResponse || !userResponse.success) {
                throw new Error(userResponse?.error || 'Kullanıcı adı alınamadı');
            }

            console.log('📱 Adım 1: Device yükleniyor...');
            const deviceLoaded = await loadDevice();
            if (!deviceLoaded) throw new Error('Device yüklenemedi');

            console.log('🚇 Adım 2: Transport\'lar oluşturuluyor...');
            const transportsCreated = await createTransports();
            if (!transportsCreated) throw new Error('Transport oluşturulamadı');

            // Adım 3: Sadece mikrofonu başlat (kayıtlı cihaz tercihiyle, exact + etiket yedekli)
            console.log('🎤 Adım 3: Mikrofon başlatılıyor...');
            const stream = await startAudio();
            if (!stream) throw new Error('Mikrofon başlatılamadı');

            // Adım 4: Audio produce et
            console.log('🎤 Adım 4: Audio produce ediliyor...');
            const audioTrack = stream.getAudioTracks()[0];
            if (audioTrack) {
                await produceAudio(audioTrack);
            }

            console.log('👀 Adım 5: Diğer kullanıcılar consume ediliyor...');
            await consumeAll();

            setJoiningStatus('joined');
            setIsReconnecting(false);
            lastPasswordRef.current = passwordToUse; // Şifreyi sakla (oda geçişi için)
            console.log('✅ Odaya başarıyla katıldın!');

            // Remember Me Logic
            if (rememberMe) {
                localStorage.setItem('savedUsername', username);
                if (passwordToUse) {
                    localStorage.setItem('savedRoomPassword', passwordToUse);
                }
            } else {
                localStorage.removeItem('savedUsername');
                localStorage.removeItem('savedRoomPassword');
            }

            // Mevcut kullanıcıları getir
            fetchPeers();

        } catch (error) {
            console.error('❌ Odaya katılma hatası:', error);
            setIsReconnecting(false);
            setJoiningStatus('idle'); // Tekrar denemeye izin ver
            setLoginError(error instanceof Error ? error.message : 'Bağlantı hatası oluştu');
        }
    };

    const handleJoinRoomRef = useRef(handleJoinRoom);
    useEffect(() => { handleJoinRoomRef.current = handleJoinRoom; });

    const triggerMediaRecovery = useCallback(() => {
        if (rejoiningRef.current || !lastPasswordRef.current) return;
        rejoiningRef.current = true;
        console.warn('⚠️ Medya / oda bağlantısı koptu, düşme uyarısı çalınıyor ve yenileniyor...');
        playDisconnectSound();
        setIsReconnecting(true);
        closeAll();
        setAvailableScreenShares([]);
        setScreenAudioMap({});
        stopMedia();
        handleJoinRoomRef.current(selectedRoomRef.current, lastPasswordRef.current)
            .then(() => {
                playReconnectSound();
            })
            .finally(() => {
                rejoiningRef.current = false;
            });
    }, [closeAll, stopMedia]);

    // Doğrudan socket disconnect/connect dinleyicisi (kısa internet kesintilerini bile anında yakalar)
    useEffect(() => {
        if (!socket) return;

        const onSocketDisconnect = () => {
            if (isJoinedRef.current && !wasJoinedOnDisconnectRef.current) {
                console.warn('🔌 Sunucu bağlantısı koptu!');
                playDisconnectSound();
                wasJoinedOnDisconnectRef.current = true;
                setIsReconnecting(true);
                closeAll();
                stopMedia();
                stopScreenShare();
                setCameraOn(false);
                cameraProducerIdRef.current = null;
            }
        };

        const onSocketConnect = () => {
            if (wasJoinedOnDisconnectRef.current && !rejoiningRef.current) {
                rejoiningRef.current = true;
                wasJoinedOnDisconnectRef.current = false;
                setTimeout(() => {
                    if (lastPasswordRef.current) {
                        console.log('🔄 Bağlantı geri geldi, odaya otomatik yeniden katılınıyor...');
                        handleJoinRoomRef.current(selectedRoomRef.current, lastPasswordRef.current)
                            .then(() => {
                                playReconnectSound();
                            })
                            .finally(() => {
                                rejoiningRef.current = false;
                            });
                    } else {
                        rejoiningRef.current = false;
                        setIsReconnecting(false);
                        setJoiningStatus('idle');
                    }
                }, 250);
            }
        };

        socket.on('disconnect', onSocketDisconnect);
        socket.on('connect', onSocketConnect);
        return () => {
            socket.off('disconnect', onSocketDisconnect);
            socket.off('connect', onSocketConnect);
        };
    }, [socket, closeAll, stopMedia, stopScreenShare]);

    // WebRTC Send/Recv transport kopmalarını yakala (failed hemen, disconnected 4.5 sn sonra kurtarır)
    useEffect(() => {
        if (!isJoined || !isConnected) return;

        if (sendTransportState === 'failed' || recvTransportState === 'failed') {
            triggerMediaRecovery();
            return;
        }

        if (sendTransportState === 'disconnected' || recvTransportState === 'disconnected') {
            const timer = setTimeout(() => {
                triggerMediaRecovery();
            }, 4500);
            return () => clearTimeout(timer);
        }
    }, [sendTransportState, recvTransportState, isJoined, isConnected, triggerMediaRecovery]);

    // Sunucu tarafında oda kaydı kaybolduysa (odada tek başına kalma durumu) uyar ve otomatik yenile
    const handledRegistrationTickRef = useRef(0);
    const joinedAtRef = useRef(0);
    const registrationLostTickRef = useRef(registrationLostTick);
    registrationLostTickRef.current = registrationLostTick;

    useEffect(() => {
        if (isJoined) {
            joinedAtRef.current = Date.now();
            handledRegistrationTickRef.current = registrationLostTickRef.current;
        } else {
            joinedAtRef.current = 0;
        }
    }, [isJoined]);

    useEffect(() => {
        if (registrationLostTick <= handledRegistrationTickRef.current) return;
        // Bu tick'i her durumda tüket ki ileride tekrar tetiklenmesin
        handledRegistrationTickRef.current = registrationLostTick;
        if (!isJoined || !isConnected || rejoiningRef.current) return;
        // Katılımdan hemen sonra (uçuştaki eski getUsers cevapları) 8 sn tolerans
        if (!joinedAtRef.current || Date.now() - joinedAtRef.current < 8000) return;
        console.warn('⚠️ Sunucu oda kaydı kayboldu, yeniden bağlanılıyor...');
        triggerMediaRecovery();
    }, [registrationLostTick, isJoined, isConnected, triggerMediaRecovery]);

    /**
     * Odadan Ayrıl
     */
    const handleLeaveRoom = () => {
        wasJoinedOnDisconnectRef.current = false;
        setIsReconnecting(false);
        emit('leaveRoom');
        playLeaveSound();
        closeAll();
        setAvailableScreenShares([]);
        setScreenAudioMap({});
        stopMedia();
        stopScreenShare();
        stopDjAudio();
        setActiveActivity(null);
        djAudioProducerIdRef.current = null;
        setCameraOn(false);
        cameraProducerIdRef.current = null;
        setJoiningStatus('idle');
        setTimeout(() => fetchPeers(), 200);
        console.log('👋 Odadan ayrıldın');
    };

    /**
     * Kamera Toggle
     * Kamera kapalıysa: kamerayı aç, produce et, videoEnabled = true
     * Kamera açıksa: producer'ı kapat, track'i durdur, videoEnabled = false
     */
    const handleCameraToggle = async () => {
        if (!cameraOn) {
            // KAMERAYI AÇ
            try {
                const stream = await openPreferredVideoStream();
                const videoTrack = stream.getVideoTracks()[0];
                if (videoTrack) {
                    // Mevcut stream'e ekle
                    if (localStream) {
                        localStream.addTrack(videoTrack);
                    }
                    // Video elementine bağla
                    if (localVideoRef.current && localStream) {
                        localVideoRef.current.srcObject = localStream;
                    }
                    // Produce et
                    const producerId = await produceVideo(videoTrack);
                    if (producerId) {
                        cameraProducerIdRef.current = producerId;
                    }
                    setCameraOn(true);
                    console.log('📷 Kamera açıldı ve produce edildi');
                }
            } catch (error) {
                console.error('❌ Kamera açılamadı:', error);
                alert('Kamera açılamadı. İzin verildi mi?');
            }
        } else {
            // KAMERAYI KAPAT
            // 1. Producer'ı kapat (karşı taraf avatar görsün)
            if (cameraProducerIdRef.current) {
                closeProducer(cameraProducerIdRef.current);
                cameraProducerIdRef.current = null;
                console.log('🛑 Kamera producer kapatıldı');
            }
            // 2. Video track'i durdur (kamera LED'i sönsün)
            if (localStream) {
                const videoTracks = localStream.getVideoTracks();
                videoTracks.forEach(track => {
                    track.stop();
                    localStream.removeTrack(track);
                    console.log('🛑 Video track durduruldu ve kaldırıldı');
                });
            }
            setCameraOn(false);
        }
    };

    const handleStartDj = useCallback(async (app: AudioAppInfo) => {
        if (!isJoined) return;
        const stream = await startDjAudio(app, () => {
            if (djAudioProducerIdRef.current) {
                closeProducer(djAudioProducerIdRef.current);
                djAudioProducerIdRef.current = null;
            }
        });
        if (!stream) return;

        if (djAudioProducerIdRef.current) {
            closeProducer(djAudioProducerIdRef.current);
            djAudioProducerIdRef.current = null;
        }

        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
            try {
                const pid = await produceAudio(audioTrack, { isDjMusic: true, djAppTitle: app.title });
                djAudioProducerIdRef.current = pid;
                console.log('🎧 DJ audio producer oluşturuldu:', pid, app.title);
            } catch (err) {
                console.error('❌ DJ audio producer oluşturulamadı:', err);
                stopDjAudio();
            }
        }
    }, [isJoined, startDjAudio, stopDjAudio, closeProducer, produceAudio]);

    const handleStopDj = useCallback(() => {
        if (djAudioProducerIdRef.current) {
            closeProducer(djAudioProducerIdRef.current);
            djAudioProducerIdRef.current = null;
        }
        stopDjAudio();
    }, [closeProducer, stopDjAudio]);

    useEffect(() => {
        if (!isJoined) {
            djAudioProducerIdRef.current = null;
            stopDjAudio();
        }
    }, [isJoined, stopDjAudio]);

    /**
     * Ekran Paylaşımı Başlat
     */
    const handleScreenShareClick = async () => {
        if (isSharing) {
            // Zaten paylaşıyorsa durdur
            stopScreenShare();
            return;
        }

        if (isElectron) {
            // Electron'da picker göster
            await getSources();
            setShowScreenPicker(true);
        } else {
            // Tarayıcıda doğrudan getDisplayMedia kullan
            const stream = await startScreenShare('', true);
            if (stream) {
                // Video produce et
                const screenTrack = stream.getVideoTracks()[0];
                if (screenTrack) {
                    const pid = await produceVideo(screenTrack, { isScreen: true });
                    screenProducerIdRef.current = pid;
                    console.log('🖥️ Ekran paylaşımı video producer oluşturuldu:', pid);
                }

                // Audio produce et (Sistem sesi varsa)
                const audioTrack = stream.getAudioTracks()[0];
                if (audioTrack) {
                    const pid = await produceAudio(audioTrack, { isScreen: true });
                    screenAudioProducerIdRef.current = pid;
                    console.log('🔊 Ekran paylaşımı audio producer oluşturuldu:', pid);
                }
            }
        }
    };

    /**
     * Ekran kaynağı seçildiğinde
     */
    const handleScreenSourceSelect = async (sourceId: string, includeAudio: boolean = true) => {
        setShowScreenPicker(false);

        const stream = await startScreenShare(sourceId, includeAudio);
        if (stream) {
            // Video produce et
            const screenTrack = stream.getVideoTracks()[0];
            if (screenTrack) {
                const pid = await produceVideo(screenTrack, { isScreen: true });
                screenProducerIdRef.current = pid;
                console.log('🖥️ Ekran paylaşımı video producer oluşturuldu:', pid);
            }

            // Audio produce et (Sistem sesi varsa)
            const audioTrack = stream.getAudioTracks()[0];
            if (audioTrack) {
                const pid = await produceAudio(audioTrack, { isScreen: true });
                screenAudioProducerIdRef.current = pid;
                console.log('🔊 Ekran paylaşımı audio producer oluşturuldu:', pid);
            }
        }
    };

    // Kullanıcı ses seviyesini değiştir
    // Kullanıcı ses seviyesini değiştir ve localStorage'a kaydet
    const handleVolumeChange = (peerId: string, volume: number) => {
        setUserVolumes(prev => ({
            ...prev,
            [peerId]: volume
        }));

        // DeviceId'ye göre localStorage'a kaydet (oturum ötekinde de geçerli olsun)
        const peer = peers.find(p => p.id === peerId);
        const peerKey = peer?.deviceId || peer?.username;
        if (peerKey) {
            try {
                const saved = JSON.parse(localStorage.getItem('demirkiran-user-volumes') || '{}');
                saved[peerKey] = volume;
                localStorage.setItem('demirkiran-user-volumes', JSON.stringify(saved));
            } catch (e) {
                console.error('Volume kaydetme hatası:', e);
            }
        }
    };

    // Peer katıldığında kaydedilmiş ses seviyesini geri yükle
    useEffect(() => {
        if (peers.length === 0) return;
        try {
            const saved = JSON.parse(localStorage.getItem('demirkiran-user-volumes') || '{}');
            const updates: Record<string, number> = {};
            peers.forEach(peer => {
                const peerKey = peer.deviceId || peer.username;
                if (peerKey && saved[peerKey] !== undefined && userVolumes[peer.id] === undefined) {
                    updates[peer.id] = saved[peerKey];
                }
            });
            if (Object.keys(updates).length > 0) {
                setUserVolumes(prev => ({ ...prev, ...updates }));
            }
        } catch (e) {
            console.error('Volume yükleme hatası:', e);
        }
    }, [peers]);

    const roomPeersInCurrent = peers.filter(p => (!p.roomId && selectedRoom === 'main') || p.roomId === selectedRoom);
    const currentRoomCount = roomPeersInCurrent.length + (isJoined ? 1 : 0);
    const totalTiles = roomPeersInCurrent.length + 1;
    const tileGridClass = totalTiles === 1 ? 'tiles-1' : totalTiles === 2 ? 'tiles-2' : 'tiles-many';
    const currentRoomLabel = selectedRoom === 'main' ? 'Ana Oda' : selectedRoom === 'side' ? 'Yan Oda' : 'Geliştirme Odası';
    const CurrentRoomIcon = selectedRoom === 'main' ? HomeIcon : selectedRoom === 'side' ? DoorIcon : WrenchIcon;

    const getRoomCount = (roomId: 'main' | 'side' | 'dev') => {
        const count = peers.filter(p => roomId === 'main' ? (!p.roomId || p.roomId === 'main') : p.roomId === roomId).length;
        return count + (isJoined && selectedRoom === roomId ? 1 : 0);
    };

    const formatMsgTime = (ts?: string) => {
        if (!ts) return '';
        const d = new Date(ts);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    };

    const handleMicChange = useCallback(async (deviceId: string) => {
        const newTrack = await changeAudioInput(deviceId);
        if (newTrack && isJoined) {
            const audioProducer = producers.find(p => p.kind === 'audio' && !p.producer.appData?.isScreen && !p.producer.appData?.isDjMusic);
            if (audioProducer && audioProducer.producer.track !== newTrack) {
                await replaceTrack(audioProducer.id, newTrack);
            }
        }
    }, [changeAudioInput, isJoined, producers, replaceTrack]);

    return (
        <div className="app-container">
            <TitleBar />
            <UpdateNotifier />

            <div className="app-body">
                {/* Ekran Paylaşımı Picker Modal */}
                {showScreenPicker && (
                    <ScreenSharePicker
                        sources={availableSources}
                        onSelect={handleScreenSourceSelect}
                        onCancel={() => setShowScreenPicker(false)}
                    />
                )}

                {/* Sol Sidebar */}
                <div className="app-content-wrapper">
                    <aside className="sidebar">
                        <div className="logo">
                            <img src={logo} alt="Logo" className="logo-img" />
                            <span className="logo-text">Demirkıran<span>CAFE</span></span>
                        </div>

                        <div className="sidebar-section">
                            <div className="sidebar-section-label">ODALAR</div>
                            <div className="room-selector">
                                {[
                                    { id: 'main' as const, label: 'Ana Oda', Icon: HomeIcon },
                                    { id: 'side' as const, label: 'Yan Oda', Icon: DoorIcon },
                                    { id: 'dev' as const, label: 'Geliştirme Odası', Icon: WrenchIcon },
                                ].map(({ id, label, Icon }) => {
                                    const count = getRoomCount(id);
                                    return (
                                        <button
                                            key={id}
                                            className={`room-btn nav-item ${selectedRoom === id ? 'active' : ''}`}
                                            onClick={() => handleSwitchRoom(id)}
                                        >
                                            <span className="nav-icon-box">
                                                <Icon size={16} />
                                            </span>
                                            <span className="nav-label">{label}</span>
                                            {count > 0 && <span className="nav-count-pill">{count}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="sidebar-section">
                            <div className="sidebar-section-label">MEDYA &amp; ARAÇLAR</div>
                            <div className="room-selector">
                                {isJoined ? (
                                    <MusicPlayer
                                        socket={socket}
                                        request={request}
                                        isDeafened={isDeafened}
                                        speakerId={activeSpeakerId}
                                        djVolume={djVolume}
                                        djMuted={djMuted}
                                        onDjVolumeChange={handleDjVolumeChange}
                                        isDjActive={isDjActive}
                                        activeDjApp={activeDjApp}
                                        availableDjApps={availableDjApps}
                                        isLoadingDjApps={isLoadingDjApps}
                                        djError={djError}
                                        remoteDjPeers={consumers
                                            .filter(c => c.kind === 'audio' && c.appData?.isDjMusic)
                                            .map(c => {
                                                const peer = peers.find(p => p.id === c.peerId);
                                                return {
                                                    id: c.peerId,
                                                    username: peer?.username || 'Kullanıcı',
                                                    appTitle: c.appData?.djAppTitle,
                                                };
                                            })}
                                        onRefreshDjApps={refreshDjApps}
                                        onStartDj={handleStartDj}
                                        onStopDj={handleStopDj}
                                    />
                                ) : (
                                    <button
                                        type="button"
                                        className="nav-item music-nav-btn disabled"
                                        disabled
                                        title="Müzik botunu kullanmak için önce bir odaya katılın"
                                    >
                                        <span className="nav-icon-box">
                                            <MusicIcon size={16} />
                                        </span>
                                        <span className="music-nav-text">
                                            <span className="music-nav-label">Müzik Botu</span>
                                            <span className="music-nav-sub">Odaya katılınca aktif</span>
                                        </span>
                                    </button>
                                )}

                                <button
                                    type="button"
                                    className={`room-btn nav-item poker-nav-btn ${activeActivity !== null ? 'active' : ''} ${activeGamesCount > 0 ? 'has-table' : ''} ${!isJoined ? 'disabled' : ''}`}
                                    disabled={!isJoined}
                                    onClick={() => isJoined && setActiveActivity((curr) => (curr === 'hub' ? null : 'hub'))}
                                    title={!isJoined ? 'Oyunları açmak için önce bir odaya katılın' : 'Oyunlar & Aktiviteler'}
                                >
                                    <span className="nav-icon-box">
                                        <span style={{ fontSize: 15, lineHeight: 1 }}>🎮</span>
                                    </span>
                                    <span className="nav-label">Oyunlar</span>
                                    {isJoined && activeGamesCount > 0 && (
                                        <span className="poker-live-badge">
                                            {activeGamesCount} Aktif
                                        </span>
                                    )}
                                </button>

                                <button
                                    className="room-btn nav-item nav-item-seyir"
                                    onClick={() => window.electronAPI ? window.electronAPI.openExternal('https://seyir.cagridemirkiran.com') : window.open('https://seyir.cagridemirkiran.com', '_blank')}
                                >
                                    <span className="nav-icon-box">
                                        <FilmIcon size={16} />
                                    </span>
                                    <span className="nav-label">Seyir</span>
                                    <ExternalLinkIcon size={13} className="nav-ext-icon" />
                                </button>
                            </div>
                        </div>

                        <div className="users-section">
                            <h3>KATILIMCILAR</h3>
                            {[
                                { id: 'main' as const, label: 'Ana Oda', Icon: HomeIcon },
                                { id: 'side' as const, label: 'Yan Oda', Icon: DoorIcon },
                                { id: 'dev' as const, label: 'Geliştirme Odası', Icon: WrenchIcon },
                            ].map(({ id, label, Icon }) => {
                                const roomPeers = peers.filter(p => id === 'main' ? (!p.roomId || p.roomId === 'main') : p.roomId === id);
                                const memberCount = roomPeers.length + (isJoined && selectedRoom === id ? 1 : 0);

                                return (
                                    <div className={`room-group ${memberCount === 0 ? 'empty' : ''}`} key={id}>
                                        <h4 className="room-group-header">
                                            <span className="room-group-title">
                                                <Icon size={13} />
                                                <span>{label}</span>
                                            </span>
                                            {memberCount > 0 && <span className="room-group-count">{memberCount}</span>}
                                        </h4>
                                        {isJoined && selectedRoom === id && (
                                            <div className={`user-item user-self ${isSpeaking ? 'user-speaking-active' : ''}`}>
                                                <Avatar name={username} size="sm" isSpeaking={isSpeaking} />
                                                <span className="user-name">
                                                    {username}
                                                    <span className="self-badge">Sen</span>
                                                </span>
                                                <div className="user-status-icons">
                                                    <button
                                                        className={`status-btn ${!audioEnabled ? 'muted' : ''}`}
                                                        onClick={handleToggleMic}
                                                        title={audioEnabled ? 'Mikrofonu Kapat (M)' : 'Mikrofonu Aç (M)'}
                                                    >
                                                        {audioEnabled ? <MicIcon size={14} /> : <MicOffIcon size={14} />}
                                                    </button>
                                                    <button
                                                        className={`status-btn ${isDeafened ? 'muted' : ''}`}
                                                        onClick={handleToggleDeafen}
                                                        title={isDeafened ? 'Sesi Aç (D)' : 'Sesi Kapat (D)'}
                                                    >
                                                        {isDeafened ? <HeadphonesOffIcon size={14} /> : <HeadphonessIcon size={14} />}
                                                    </button>
                                                    {isSharing && (
                                                        <span className="status-icon user-sharing" title="Ekran Paylaşıyor">
                                                            <MonitorIcon size={14} />
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                        {roomPeers.map((peer) => (
                                            <SidebarPeer
                                                key={peer.id}
                                                peer={peer}
                                                consumers={consumers}
                                                volume={userVolumes[peer.id] ?? 100}
                                                onVolumeChange={handleVolumeChange}
                                            />
                                        ))}
                                    </div>
                                );
                            })}
                        </div>

                        <div className="sidebar-footer">
                            <PingMeter ping={ping} status={pingStatus} />
                            <button className="settings-btn" onClick={() => setShowSettings(true)} title="Ayarlar">
                                <SettingsIcon size={15} />
                                <span>Ayarlar</span>
                            </button>
                        </div>
                    </aside>

                    {/* Ana İçerik */}
                    <main className="main-content">
                        <header className="top-bar">
                            <div className="top-bar-left">
                                <span className="top-bar-room-icon">
                                    <CurrentRoomIcon size={16} />
                                </span>
                                <h2 className="top-bar-title">{currentRoomLabel}</h2>
                                {isJoined && (
                                    <span className="top-bar-meta">{currentRoomCount} katılımcı</span>
                                )}
                                <span
                                    className={`status-pill ${isConnected ? 'connected' : 'disconnected'}`}
                                    title={clientId ? `ID: ${clientId}` : undefined}
                                >
                                    <span className="status-dot" />
                                    <span>{isConnected ? 'Bağlı' : 'Bağlantı Yok'}</span>
                                </span>
                            </div>

                            {isJoined && (
                                <div className="top-bar-right">
                                    <div className="top-bar-audio-pill">
                                        <button
                                            className={`top-bar-icon-btn ${!audioEnabled ? 'muted' : ''}`}
                                            onClick={handleToggleMic}
                                            title={audioEnabled ? 'Mikrofonu Kapat (M)' : 'Mikrofonu Aç (M)'}
                                        >
                                            {audioEnabled ? <MicIcon size={16} /> : <MicOffIcon size={16} />}
                                        </button>
                                        <button
                                            className={`top-bar-icon-btn ${isDeafened ? 'muted' : ''}`}
                                            onClick={handleToggleDeafen}
                                            title={isDeafened ? 'Sesi Aç (D)' : 'Sesi Kapat (D)'}
                                        >
                                            {isDeafened ? <HeadphonesOffIcon size={16} /> : <HeadphonessIcon size={16} />}
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        className="profile-chip"
                                        onClick={() => setShowSettings(true)}
                                        title="Ayarları Aç"
                                    >
                                        <Avatar name={username} size="sm" isSpeaking={isSpeaking} />
                                        <span className="profile-name">{username}</span>
                                    </button>
                                </div>
                            )}
                        </header>

                        {(isReconnecting || (!isConnected && isJoined)) && (
                            <div className="reconnect-banner" role="status">
                                <span className="reconnect-dot" />
                                <span>Sunucu bağlantısı koptu — yeniden bağlanılıyor...</span>
                            </div>
                        )}

                        {!isJoined ? (
                            joiningStatus === 'connecting' ? (
                                <div className="connect-screen">
                                    <div className="connect-card connect-card-loading">
                                        <div className="connect-spinner">⚡</div>
                                        <h2>Odaya bağlanılıyor...</h2>
                                        <p className="connect-subtitle">{currentRoomLabel}</p>
                                    </div>
                                </div>
                            ) : (
                                <div className="connect-screen">
                                    <div className="connect-card">
                                        <div className="connect-room-tabs">
                                            {[
                                                { id: 'main' as const, label: 'Ana Oda' },
                                                { id: 'side' as const, label: 'Yan Oda' },
                                                { id: 'dev' as const, label: 'Geliştirme' },
                                            ].map(({ id, label }) => (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    className={`connect-room-tab ${selectedRoom === id ? 'active' : ''}`}
                                                    onClick={() => handleSwitchRoom(id)}
                                                >
                                                    {label}
                                                </button>
                                            ))}
                                        </div>

                                        <img src={logo} alt="DemirkıranCAFE" className="connect-logo" />
                                        <h1>{currentRoomLabel}&apos;na Hoş Geldin!</h1>
                                        <p>Odaya katılmak için bilgilerini gir</p>

                                        <div className="input-group">
                                            <span className="input-icon">
                                                <UserIcon size={16} />
                                            </span>
                                            <input
                                                type="text"
                                                placeholder="Kullanıcı Adı"
                                                value={username}
                                                onChange={(e) => setUsername(e.target.value)}
                                                className="username-input"
                                            />
                                        </div>

                                        <div className={`input-group ${loginError ? 'has-error' : ''}`}>
                                            <span className="input-icon">
                                                <LockIcon size={16} />
                                            </span>
                                            <input
                                                type="password"
                                                placeholder="Oda Şifresi"
                                                value={roomPassword}
                                                onChange={(e) => {
                                                    setRoomPassword(e.target.value);
                                                    if (loginError) setLoginError(null);
                                                }}
                                                onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
                                                className={`username-input password-input ${loginError ? 'input-error' : ''}`}
                                            />
                                        </div>

                                        {loginError && (
                                            <div className="error-message">
                                                {loginError}
                                            </div>
                                        )}

                                        <div className="remember-me-container">
                                            <label className="remember-me-label toggle-switch">
                                                <input
                                                    type="checkbox"
                                                    className="remember-me-checkbox"
                                                    checked={rememberMe}
                                                    onChange={(e) => setRememberMe(e.target.checked)}
                                                />
                                                <span className="toggle-track" />
                                                <span>Beni Hatırla</span>
                                            </label>
                                        </div>

                                        <button
                                            onClick={() => handleJoinRoom()}
                                            className="connect-button"
                                            disabled={!isConnected}
                                        >
                                            {!isConnected ? 'Sunucu Bekleniyor...' : 'Odaya Katıl'}
                                        </button>

                                        {!isConnected && (
                                            <p className="warning-text">
                                                ⚠️ Backend&apos;e bağlanılamıyor. <code>npm run start:dev</code> çalışıyor mu?
                                            </p>
                                        )}
                                    </div>
                                </div>
                            )
                        ) : (
                            <div className="room-view">
                                {/* Video ve Chat container - yan yana */}
                                <div className="room-content">
                                    {/* Sol: Sahne + Floating Kontrol Dock */}
                                    <div className="video-section">
                                        {activeActivity === 'hub' ? (
                                            <ActivitiesHub
                                                overview={roomOverview}
                                                myUserId={deviceId}
                                                onSelect={(game) => setActiveActivity(game)}
                                                onClose={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'poker' ? (
                                            <PokerActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'blackjack' ? (
                                            <BlackjackActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'isim-sehir' ? (
                                            <IsimSehirActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'chess' ? (
                                            <ChessActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'minigolf' ? (
                                            <MiniGolfActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'roulette' ? (
                                            <RouletteActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : activeActivity === 'uc-iki-bir' ? (
                                            <UcIkiBirActivity
                                                socket={socket}
                                                roomId={selectedRoom}
                                                userId={deviceId}
                                                displayName={username || 'Oyuncu'}
                                                speakingMap={speakingMap}
                                                onBackToHub={() => setActiveActivity('hub')}
                                                onExit={() => setActiveActivity(null)}
                                            />
                                        ) : (
                                        <div className={`video-grid ${(isSharing && screenStream) || consumers.find(c => c.appData?.isScreen) || availableScreenShares.length > 0 ? 'presentation-active' : tileGridClass}`}>
                                            {/* Sunum Modu Aktifse */}
                                            {((isSharing && screenStream) || consumers.find(c => c.appData?.isScreen) || availableScreenShares.length > 0) ? (
                                                <>
                                                    {/* Üst Bar: Katılımcılar */}
                                                    <div className="participants-top-bar">
                                                        {/* Ben */}
                                                        <div className={`video-container self-video ${isSpeaking ? 'speaking' : ''}`}>
                                                            <video
                                                                ref={localVideoRef}
                                                                autoPlay
                                                                muted
                                                                playsInline
                                                                className={`video-element ${!cameraOn ? 'hidden' : ''}`}
                                                            />
                                                            {!cameraOn && (
                                                                <div className="video-placeholder-content">
                                                                    <Avatar name={username} size="xl" isSpeaking={isSpeaking} />
                                                                    <div className="placeholder-name">{username}</div>
                                                                </div>
                                                            )}
                                                            <div className="video-label">
                                                                <span>{username}</span>
                                                                <span className="label-self-tag">Sen</span>
                                                            </div>
                                                        </div>

                                                        {/* Diğerleri (Sadece Kamera olanlar) */}
                                                        {roomPeersInCurrent.map((peer) => (
                                                            <RemoteVideoGridItem
                                                                key={peer.id}
                                                                peer={peer}
                                                                consumers={consumers}
                                                                size="sm"
                                                                setContextMenu={setContextMenu}
                                                                excludeScreen={true}
                                                            />
                                                        ))}
                                                    </div>

                                                    {/* Ana Alan: Ekran Paylaşımı */}
                                                    <div className="presentation-hero">
                                                        {isSharing && screenStream ? (
                                                            // Local Screen Share View
                                                            showLocalScreenPreview ? (
                                                                <div className="video-container screen-share-video">
                                                                    <video
                                                                        ref={screenVideoRef}
                                                                        autoPlay
                                                                        muted
                                                                        playsInline
                                                                        className="video-element"
                                                                    />
                                                                    <div className="video-overlay-controls">
                                                                        <button
                                                                            className="btn-ghost"
                                                                            onClick={() => setShowLocalScreenPreview(false)}
                                                                        >
                                                                            Önizlemeyi Gizle
                                                                        </button>
                                                                    </div>
                                                                    <div className="video-label">
                                                                        <MonitorIcon size={13} />
                                                                        <span>Ekran Paylaşımınız</span>
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div className="video-container screen-share-placeholder screen-placeholder">
                                                                    <div className="screen-placeholder-icon">
                                                                        <MonitorIcon size={36} />
                                                                    </div>
                                                                    <h3>Ekranını Paylaşıyorsun</h3>
                                                                    <p>Yankı yapmaması için önizleme kapalı.</p>
                                                                    <button
                                                                        className="btn-primary"
                                                                        onClick={() => setShowLocalScreenPreview(true)}
                                                                    >
                                                                        Kendi Yayınımı Gör
                                                                    </button>
                                                                </div>
                                                            )
                                                        ) : (
                                                            (() => {
                                                                // 1. Zaten izlediğimiz bir yayın var mı?
                                                                const screenConsumer = consumers.find(c => c.appData?.isScreen && c.kind === 'video');
                                                                if (screenConsumer) {
                                                                    const owner = peers.find(p => p.id === screenConsumer.peerId);
                                                                    const effectiveStreamVolume = isStreamMuted ? 0 : streamVolume;
                                                                    return (
                                                                        <div className="video-container remote-screen-share"
                                                                            onContextMenu={(e) => {
                                                                                e.preventDefault();
                                                                                setContextMenu({
                                                                                    x: e.clientX,
                                                                                    y: e.clientY,
                                                                                    peerId: screenConsumer.peerId
                                                                                });
                                                                            }}
                                                                            onDoubleClick={(e) => {
                                                                                const target = e.currentTarget;
                                                                                if (document.fullscreenElement) {
                                                                                    document.exitFullscreen();
                                                                                } else {
                                                                                    target.requestFullscreen().catch(err => console.error('Fullscreen error:', err));
                                                                                }
                                                                            }}
                                                                        >
                                                                            <VideoPlayer stream={screenConsumer.stream} />
                                                                            <div className="video-label">
                                                                                <MonitorIcon size={13} />
                                                                                <span>{owner?.username || 'Biri'} Ekran Paylaşıyor</span>
                                                                            </div>
                                                                            <div
                                                                                className="remote-stream-controls"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                onDoubleClick={(e) => e.stopPropagation()}
                                                                            >
                                                                                <div className="stream-volume-pill" title="Yayın Sesi">
                                                                                    <button
                                                                                        type="button"
                                                                                        className={`stream-mute-btn ${effectiveStreamVolume === 0 ? 'muted' : ''}`}
                                                                                        onClick={handleToggleStreamMute}
                                                                                        title={effectiveStreamVolume === 0 ? 'Yayın Sesini Aç' : 'Yayın Sesini Kapat'}
                                                                                    >
                                                                                        {effectiveStreamVolume === 0 ? <VolumeMuteIcon size={15} /> : <VolumeIcon size={15} />}
                                                                                    </button>
                                                                                    <input
                                                                                        type="range"
                                                                                        min="0"
                                                                                        max="100"
                                                                                        value={effectiveStreamVolume}
                                                                                        onChange={(e) => handleStreamVolumeChange(Number(e.target.value))}
                                                                                        title={`Yayın Sesi: ${effectiveStreamVolume}%`}
                                                                                    />
                                                                                    <span className="stream-volume-value">{effectiveStreamVolume}%</span>
                                                                                </div>
                                                                                <button
                                                                                    type="button"
                                                                                    className="leave-stream-btn"
                                                                                    onClick={() => handleLeaveStream(screenConsumer.peerId, screenConsumer.producerId)}
                                                                                    title="Yayından çık"
                                                                                >
                                                                                    <PhoneOffIcon size={14} />
                                                                                    <span>Yayından Çık</span>
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                }

                                                                // 2. İzlenmeye hazır (bekleyen) yayın var mı?
                                                                if (availableScreenShares.length > 0) {
                                                                    return (
                                                                        <div className="stream-list">
                                                                            {availableScreenShares.map(share => {
                                                                                const owner = peers.find(p => p.id === share.peerId);
                                                                                return (
                                                                                    <div key={share.producerId} className="stream-card">
                                                                                        <div className="stream-card-icon">
                                                                                            <MonitorIcon size={26} />
                                                                                        </div>
                                                                                        <h3>{owner?.username || 'Biri'} Ekran Paylaşıyor</h3>
                                                                                        <button
                                                                                            className="btn-primary"
                                                                                            onClick={async () => {
                                                                                                await consumeProducer(share.producerId);
                                                                                                const audioPid = screenAudioMap[share.peerId];
                                                                                                if (audioPid) {
                                                                                                    console.log('🔊 Bekleyen ekran sesi consume ediliyor:', audioPid);
                                                                                                    await consumeProducer(audioPid);
                                                                                                }
                                                                                            }}
                                                                                        >
                                                                                            Yayını İzle
                                                                                        </button>
                                                                                    </div>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    );
                                                                }

                                                                return null;
                                                            })()
                                                        )}
                                                    </div>
                                                </>
                                            ) : (
                                                /* Standart Grid Modu */
                                                <>
                                                    {/* Kendi video'muz */}
                                                    <div className={`video-container self-video ${isSpeaking ? 'speaking' : ''}`}>
                                                        <video
                                                            ref={localVideoRef}
                                                            autoPlay
                                                            muted
                                                            playsInline
                                                            className={`video-element ${!cameraOn ? 'hidden' : ''}`}
                                                        />
                                                        {!cameraOn && (
                                                            <div className="video-placeholder-content">
                                                                <Avatar name={username} size="xl" isSpeaking={isSpeaking} />
                                                                <div className="placeholder-name">{username}</div>
                                                            </div>
                                                        )}
                                                        <div className="video-label">
                                                            <span>{username}</span>
                                                            <span className="label-self-tag">Sen</span>
                                                        </div>
                                                    </div>

                                                    {/* Diğer kullanıcıların video'ları */}
                                                    {roomPeersInCurrent.map((peer) => (
                                                        <RemoteVideoGridItem
                                                            key={peer.id}
                                                            peer={peer}
                                                            consumers={consumers}
                                                            size="xl"
                                                            setContextMenu={setContextMenu}
                                                            showStatusIcons={true}
                                                        />
                                                    ))}
                                                </>
                                            )}
                                        </div>
                                        )}

                                        {/* Floating Kontrol Dock */}
                                        <div className="control-bar">
                                            <div className="control-buttons">
                                                <button
                                                    className={`control-button ${!audioEnabled ? 'muted' : ''}`}
                                                    onClick={handleToggleMic}
                                                    title={audioEnabled ? 'Mikrofonu Kapat (M)' : 'Mikrofonu Aç (M)'}
                                                >
                                                    {audioEnabled ? <MicIcon size={18} /> : <MicOffIcon size={18} />}
                                                </button>
                                                <button
                                                    className={`control-button ${isDeafened ? 'muted' : ''}`}
                                                    onClick={handleToggleDeafen}
                                                    title={isDeafened ? 'Sesi Aç (D)' : 'Sesi Kapat (D)'}
                                                >
                                                    {isDeafened ? <HeadphonesOffIcon size={18} /> : <HeadphonessIcon size={18} />}
                                                </button>
                                            </div>

                                            <span className="dock-divider" aria-hidden="true" />

                                            <div className="control-buttons">
                                                <button
                                                    className={`control-button camera-button ${!cameraOn ? 'muted' : ''}`}
                                                    onClick={handleCameraToggle}
                                                    title={cameraOn ? 'Kamerayı Kapat' : 'Kamerayı Aç'}
                                                >
                                                    {cameraOn ? <CameraIcon size={18} /> : <CameraOffIcon size={18} />}
                                                </button>
                                                <button
                                                    className={`control-button screen-button ${isSharing ? 'active' : ''}`}
                                                    onClick={handleScreenShareClick}
                                                    title={isSharing ? 'Ekran Paylaşımını Durdur' : 'Ekran Paylaş'}
                                                >
                                                    <MonitorIcon size={18} />
                                                </button>
                                                <QualitySelector
                                                    currentQuality={currentQuality}
                                                    onQualityChange={setQuality}
                                                />
                                            </div>

                                            <span className="dock-divider" aria-hidden="true" />

                                            <button
                                                className="control-button leave-button"
                                                onClick={handleLeaveRoom}
                                                title="Odadan Ayrıl"
                                            >
                                                <PhoneOffIcon size={17} />
                                                <span>Ayrıl</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Sağ: Chat Panel */}
                                    <div
                                        className="chat-section"
                                        onDragOver={handleDragOver}
                                        onDragLeave={handleDragLeave}
                                        onDrop={handleDrop}
                                    >
                                        {isDragging && (
                                            <div className="drag-overlay">
                                                📂 Dosyayı Buraya Bırak
                                            </div>
                                        )}
                                        <div className="chat-header-integrated">
                                            <ChatIcon size={16} />
                                            <h3>Sohbet</h3>
                                            <button
                                                type="button"
                                                className={`chat-mute-btn ${chatVolume === 0 ? 'muted' : ''}`}
                                                onClick={() => {
                                                    const next = chatVolume === 0 ? 70 : 0;
                                                    setChatVolumeState(next);
                                                    setChatVolume(next);
                                                }}
                                                title={chatVolume === 0 ? 'Sohbet Sesini Aç' : 'Sohbet Sesini Kapat'}
                                            >
                                                {chatVolume === 0 ? <VolumeMuteIcon size={14} /> : <VolumeIcon size={14} />}
                                            </button>
                                            {chatMessages.length > 0 && (
                                                <span className="chat-count-pill">{chatMessages.length}</span>
                                            )}
                                        </div>
                                        <div className="chat-messages-integrated">
                                            {chatMessages.length === 0 ? (
                                                <div className="chat-empty-integrated">
                                                    <ChatIcon size={28} />
                                                    <p>Henüz mesaj yok</p>
                                                </div>
                                            ) : (
                                                chatMessages.map((msg, index) => {
                                                    const isOwnMessage = msg.senderId === clientId;
                                                    const userColor = getUserColor(msg.senderName || msg.senderId);

                                                    // Check if previous message was from same sender
                                                    const previousMsg = index > 0 ? chatMessages[index - 1] : null;
                                                    const isSameSender = previousMsg?.senderId === msg.senderId;
                                                    const timeStr = formatMsgTime(msg.timestamp);

                                                    return (
                                                        <div
                                                            key={msg.id}
                                                            className={`chat-msg ${isOwnMessage ? 'own' : ''} ${isSameSender ? 'same-sender' : ''}`}
                                                        >
                                                            {/* Avatar: Visibility hidden if same sender to keep alignment */}
                                                            <div
                                                                className="avatar-wrapper"
                                                                style={{ visibility: isSameSender ? 'hidden' : 'visible' }}
                                                            >
                                                                {!isSameSender && <Avatar name={msg.senderName} size="sm" />}
                                                            </div>

                                                            <div className="msg-content">
                                                                {/* Isim: Grubun ilk mesajındaysa HERKES için göster */}
                                                                {!isSameSender && (
                                                                    <div className="msg-header-row">
                                                                        <span className="msg-sender" style={{ color: isOwnMessage ? 'var(--success)' : userColor }}>
                                                                            {msg.senderName}
                                                                        </span>
                                                                        {timeStr && <span className="msg-time">{timeStr}</span>}
                                                                    </div>
                                                                )}

                                                                <div
                                                                    className="msg-bubble"
                                                                    style={{
                                                                        borderLeft: !isOwnMessage ? `3px solid ${userColor}` : 'none',
                                                                        borderRight: isOwnMessage ? `3px solid ${userColor}` : 'none'
                                                                    }}
                                                                >
                                                                    <LinkifiedText text={msg.message} />
                                                                    {msg.file && (
                                                                        <div className="chat-file-attachment">
                                                                            {msg.file.type.startsWith('image/') ? (
                                                                                <img
                                                                                    src={msg.file.data}
                                                                                    alt={msg.file.name}
                                                                                    className="chat-file-image"
                                                                                    onClick={() => {
                                                                                        const w = window.open("");
                                                                                        w?.document.write('<img src="' + msg.file?.data + '" style="max-width:100%;"/>');
                                                                                    }}
                                                                                />
                                                                            ) : (
                                                                                <a href={msg.file.data} download={msg.file.name} className="file-download-link">
                                                                                    <PaperclipIcon size={16} />
                                                                                    {msg.file.name}
                                                                                </a>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                            <div ref={chatEndRef} />
                                        </div>
                                        <form className="chat-input-integrated" onSubmit={(e) => {
                                            e.preventDefault();
                                            const input = e.currentTarget.querySelector('input[type="text"]') as HTMLInputElement;
                                            if (input && input.value.trim()) {
                                                handleSendMessage(input.value.trim());
                                                input.value = '';
                                                setShowEmojiPicker(false);
                                            }
                                        }}>
                                            {showEmojiPicker && (
                                                <div className="emoji-picker-popover">
                                                    <EmojiPicker
                                                        theme={Theme.DARK}
                                                        emojiStyle={EmojiStyle.NATIVE}
                                                        width="100%"
                                                        height={300}
                                                        previewConfig={{ showPreview: false }}
                                                        onEmojiClick={(emojiData: EmojiClickData) => {
                                                            const input = document.querySelector('.chat-input-integrated input[type="text"]') as HTMLInputElement;
                                                            if (input) {
                                                                const start = input.selectionStart || 0;
                                                                const end = input.selectionEnd || 0;
                                                                const text = input.value;
                                                                const before = text.substring(0, start);
                                                                const after = text.substring(end);
                                                                input.value = before + emojiData.emoji + after;
                                                                const newCursorPos = start + emojiData.emoji.length;
                                                                input.setSelectionRange(newCursorPos, newCursorPos);
                                                                input.focus();
                                                            }
                                                        }}
                                                    />
                                                </div>
                                            )}

                                            <div className="chat-composer">
                                                <input
                                                    type="file"
                                                    ref={fileInputRef}
                                                    style={{ display: 'none' }}
                                                    onChange={handleFileSelect}
                                                />
                                                <button
                                                    type="button"
                                                    className="emoji-button chat-action-btn"
                                                    onClick={() => fileInputRef.current?.click()}
                                                    title="Dosya Gönder"
                                                >
                                                    <PaperclipIcon size={17} />
                                                </button>

                                                <button
                                                    type="button"
                                                    className="emoji-button chat-action-btn"
                                                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                                                    title="Emoji Ekle"
                                                >
                                                    <SmileIcon size={17} />
                                                </button>

                                                <input
                                                    type="text"
                                                    placeholder="Mesaj yaz..."
                                                    maxLength={500}
                                                    onClick={() => setShowEmojiPicker(false)}
                                                />
                                                <button type="submit" title="Gönder">
                                                    <SendIcon size={15} />
                                                </button>
                                            </div>
                                        </form>
                                    </div>
                                </div>

                                {/* Audio Elements for Remote Streams (GÖRÜNMEZ AMA SES VERİR) */}
                                {/* Normal kullanıcı sesleri */}
                                {consumers.filter(c => c.kind === 'audio' && !c.appData?.isBot && !c.appData?.isScreen && !c.appData?.isDjMusic).map(consumer => (
                                    <AudioPlayer
                                        key={consumer.id}
                                        stream={consumer.stream}
                                        muted={isDeafened}
                                        volume={Math.min(100, Math.round(((userVolumes[consumer.peerId] ?? 100) * speakerVolume) / 100))}
                                        speakerId={activeSpeakerId}
                                    />
                                ))}
                                {/* Ekran paylaşımı yayın sesleri (bağımsız ses ayarı) */}
                                {consumers.filter(c => c.kind === 'audio' && !c.appData?.isBot && c.appData?.isScreen).map(consumer => (
                                    <AudioPlayer
                                        key={consumer.id}
                                        stream={consumer.stream}
                                        muted={isDeafened || isStreamMuted || streamVolume === 0}
                                        volume={Math.min(100, Math.round((streamVolume * speakerVolume) / 100))}
                                        speakerId={activeSpeakerId}
                                    />
                                ))}
                                {/* DJ Modu uygulama sesleri (Bağımsız 0%–200% GainNode ses kontrolü) */}
                                {consumers.filter(c => c.kind === 'audio' && !c.appData?.isBot && c.appData?.isDjMusic).map(consumer => (
                                    <DjAudioPlayer
                                        key={consumer.id}
                                        stream={consumer.stream}
                                        muted={isDeafened || djMuted || djVolume === 0}
                                        volume={Math.round((djVolume * speakerVolume) / 100)}
                                        speakerId={activeSpeakerId}
                                    />
                                ))}
                            </div>
                        )}
                    </main>
                </div>
            </div>
            <SettingsPanel
                isOpen={showSettings}
                onClose={() => setShowSettings(false)}
                onMicChange={handleMicChange}
                onSpeakerChange={setActiveSpeakerId}
                onCameraChange={changeVideoInput}
                onThresholdChange={(val) => setMicThreshold(val)}
                onSpeakerVolumeChange={setSpeakerVolume}
                onChatVolumeChange={setChatVolumeState}
            />

            {/* Sağ Tık Menüsü (Volume Kontrol) */}
            {contextMenu && (
                <div
                    className="context-menu"
                    style={{ top: contextMenu.y, left: contextMenu.x }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="context-menu-title">Kullanıcı Sesi</div>
                    <div className="context-menu-slider-row">
                        <span>🔊</span>
                        <input
                            type="range"
                            min="0"
                            max="100"
                            value={userVolumes[contextMenu.peerId] ?? 100}
                            onChange={(e) => handleVolumeChange(contextMenu.peerId, Number(e.target.value))}
                        />
                        <span className="context-menu-value">{userVolumes[contextMenu.peerId] ?? 100}%</span>
                    </div>
                    {consumers.some(c => c.peerId === contextMenu.peerId && c.appData?.isScreen) && (
                        <>
                            <div className="context-menu-title" style={{ marginTop: 10 }}>Yayın Sesi</div>
                            <div className="context-menu-slider-row">
                                <span>🖥️</span>
                                <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    value={isStreamMuted ? 0 : streamVolume}
                                    onChange={(e) => handleStreamVolumeChange(Number(e.target.value))}
                                />
                                <span className="context-menu-value">{isStreamMuted ? 0 : streamVolume}%</span>
                            </div>
                        </>
                    )}
                    {consumers.some(c => c.peerId === contextMenu.peerId && c.appData?.isDjMusic) && (
                        <>
                            <div className="context-menu-title" style={{ marginTop: 10 }}>DJ Sesi</div>
                            <div className="context-menu-slider-row">
                                <span>🎧</span>
                                <input
                                    type="range"
                                    min="0"
                                    max="200"
                                    value={djMuted ? 0 : djVolume}
                                    onChange={(e) => handleDjVolumeChange(Number(e.target.value), false)}
                                />
                                <span className="context-menu-value">{djMuted ? 0 : djVolume}%</span>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * Video Player Bileşeni
 */
function VideoPlayer({ stream }: { stream: MediaStream }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const isSpeaking = useAudioLevel(stream);
    const [stats, setStats] = useState('');

    useEffect(() => {
        if (videoRef.current) {
            videoRef.current.srcObject = stream;
        }

        // Basit çözünürlük takibi (Debug için)
        const interval = setInterval(() => {
            if (videoRef.current) {
                const { videoWidth, videoHeight } = videoRef.current;
                if (videoWidth) {
                    setStats(`${videoWidth}x${videoHeight}`);
                }
            }
        }, 1000);
        return () => clearInterval(interval);
    }, [stream]);

    return (
        <div className="video-wrapper" style={{ position: 'relative' }}>
            <video
                ref={videoRef}
                autoPlay
                playsInline
                className={`video-element ${isSpeaking ? 'speaking' : ''}`}
            />
            {stats && <div style={{
                position: 'absolute',
                top: 5,
                left: 5,
                background: 'rgba(0,0,0,0.5)',
                color: 'white',
                padding: '2px 5px',
                fontSize: '10px',
                borderRadius: '4px',
                pointerEvents: 'none'
            }}>{stats}</div>}
        </div>
    );
}

/**
 * Audio Player Bileşeni
 */
/**
 * Audio Player Bileşeni
 */
function AudioPlayer({ stream, muted, volume = 100, speakerId }: { stream: MediaStream; muted: boolean, volume?: number, speakerId?: string }) {
    const audioRef = useRef<HTMLAudioElement>(null);

    // Hoparlör değişimi (Sink ID)
    useEffect(() => {
        const audio = audioRef.current;
        if (audio && speakerId && (audio as any).setSinkId) {
            (audio as any).setSinkId(speakerId)
                .then(() => console.log(`🔊 [AudioPlayer] Hoparlör değiştirildi: ${speakerId} (Stream: ${stream.id})`))
                .catch((e: any) => console.error(`❌ [AudioPlayer] Hoparlör değiştirilemedi: ${speakerId}`, e));
        }
    }, [speakerId, stream.id]); // added stream.id to deps so if component stays mounted but stream changes it logs

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio || !stream) {
            console.log(`[AudioPlayer] Stream yok veya audio ref eksik. Stream:`, stream);
            return;
        }

        console.log(`[AudioPlayer] 🎵 Stream bağlandı: ${stream.id}, Tracks:`, stream.getAudioTracks().map(t => t.readyState));
        audio.srcObject = stream;

        const playAudio = async () => {
            try {
                await audio.play();
                console.log(`🔊 [AudioPlayer] Audio playback started for stream: ${stream.id}`);
            } catch (error) {
                console.warn(`⚠️ [AudioPlayer] Audio autoplay blocked:`, error);
                const handleInteraction = async () => {
                    try {
                        await audio.play();
                        console.log(`🔊 [AudioPlayer] Audio playback started after interaction for stream: ${stream.id}`);
                        document.removeEventListener('click', handleInteraction);
                    } catch (e) {
                        console.error(`[AudioPlayer] Audio play failed after interaction:`, e);
                    }
                };
                document.addEventListener('click', handleInteraction);
            }
        };

        playAudio();

        return () => {
            console.log(`[AudioPlayer] 🛑 Component unmounting / Stream değişiyor. Stream ID: ${stream.id}`);
        }
    }, [stream]);

    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.volume = volume / 100;
        }
    }, [volume]);

    return (
        <audio
            ref={audioRef}
            muted={muted}
            playsInline
            autoPlay // Eksikti, eklendi. (WebRTC için önemli)
            style={{ display: 'none' }}
        />
    );
}

/**
 * DJ Modu ses oynatıcısı (Web Audio GainNode ile %0–%200 boost destekli)
 */
function DjAudioPlayer({ stream, muted, volume = 100, speakerId }: { stream: MediaStream; muted: boolean; volume?: number; speakerId?: string }) {
    const pullRef = useRef<HTMLAudioElement>(null);
    const ctxRef = useRef<AudioContext | null>(null);
    const gainRef = useRef<GainNode | null>(null);
    const volRef = useRef({ volume, muted });
    volRef.current = { volume, muted };

    useEffect(() => {
        const el = pullRef.current;
        if (!el || !stream) return;
        el.srcObject = stream;
        el.play().catch(() => { });

        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;

        const ctx: AudioContext = new AudioContextClass();
        const source = ctx.createMediaStreamSource(stream);
        const gain = ctx.createGain();
        const initialGain = volRef.current.muted ? 0 : Math.max(0, Math.min(2, volRef.current.volume / 100));
        gain.gain.value = initialGain;
        source.connect(gain);
        gain.connect(ctx.destination);

        ctxRef.current = ctx;
        gainRef.current = gain;

        if (speakerId && typeof (ctx as any).setSinkId === 'function') {
            (ctx as any).setSinkId(speakerId).catch((e: any) => console.warn('⚠️ [DjAudioPlayer] Hoparlör ayarlanamadı:', e));
        }

        const handleResume = () => {
            if (ctx.state === 'suspended') {
                ctx.resume().catch(() => { });
            }
            document.removeEventListener('click', handleResume);
        };
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {
                document.addEventListener('click', handleResume);
            });
        }

        return () => {
            document.removeEventListener('click', handleResume);
            try { source.disconnect(); } catch { }
            try { gain.disconnect(); } catch { }
            try { ctx.close(); } catch { }
            ctxRef.current = null;
            gainRef.current = null;
        };
    }, [stream]);

    useEffect(() => {
        const ctx = ctxRef.current;
        const gain = gainRef.current;
        if (!ctx || !gain) return;
        const target = muted ? 0 : Math.max(0, Math.min(2, volume / 100));
        try {
            gain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
        } catch {
            gain.gain.value = target;
        }
    }, [volume, muted]);

    useEffect(() => {
        const ctx = ctxRef.current;
        if (ctx && speakerId && typeof (ctx as any).setSinkId === 'function') {
            (ctx as any).setSinkId(speakerId).catch((e: any) => console.warn('⚠️ [DjAudioPlayer] Hoparlör değiştirilemedi:', e));
        }
    }, [speakerId]);

    return (
        <audio
            ref={pullRef}
            autoPlay
            playsInline
            muted
            style={{ display: 'none' }}
        />
    );
}

/**
 * Remote peer grid item for displaying video or placeholder with avatar
 */
function RemoteVideoGridItem({
    peer,
    consumers,
    size = 'xl',
    setContextMenu,
    excludeScreen = false,
    showStatusIcons = false
}: {
    peer: any;
    consumers: any[];
    size?: 'sm' | 'xl';
    setContextMenu: (val: any) => void;
    excludeScreen?: boolean;
    showStatusIcons?: boolean;
}) {
    const videoConsumer = consumers.find(c => c.peerId === peer.id && c.kind === 'video' && (!excludeScreen || !c.appData?.isScreen));
    const audioConsumer = consumers.find(c => c.peerId === peer.id && c.kind === 'audio' && !c.appData?.isScreen && !c.appData?.isDjMusic);
    const hasVideo = !!videoConsumer;

    const rawIsSpeaking = useAudioLevel(audioConsumer?.stream || null);
    const isSpeaking = rawIsSpeaking && !peer.isMicMuted;

    return (
        <div
            className={`video-container ${hasVideo ? 'remote-video' : 'remote-no-video'} ${isSpeaking ? 'speaking' : ''}`}
            onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    peerId: peer.id
                });
            }}
            onClick={(e) => {
                if (size === 'xl') { // only fullscreen in grid mode
                    const target = e.currentTarget;
                    if (document.fullscreenElement) {
                        document.exitFullscreen();
                    } else {
                        target.requestFullscreen().catch(err => console.error("Fullscreen error:", err));
                    }
                }
            }}
            title={hasVideo && size === 'xl' ? "Tam ekran için tıkla" : `${peer.username} (Kamera kapalı)`}
            style={size === 'xl' ? { cursor: 'pointer' } : {}}
        >
            {hasVideo ? (
                <VideoPlayer stream={videoConsumer.stream} />
            ) : (
                <div className="video-placeholder-content">
                    <Avatar name={peer.username} size={size} isSpeaking={isSpeaking} />
                    <div className="placeholder-name">{peer.username}</div>
                </div>
            )}

            <div className="video-label" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span>{peer.username}</span>
                {showStatusIcons && (
                    <div className="video-status-icons" style={{ display: 'flex', gap: '2px' }}>
                        {peer.isMicMuted && (
                            <MicOffIcon size={14} style={{ color: '#ff4d4d' }} />
                        )}
                        {peer.isDeafened && (
                            <HeadphonesOffIcon size={14} style={{ color: '#ff4d4d' }} />
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

/**
 * Sidebar Peer Bileşeni (Ses aktivitesi için)
 */
function SidebarPeer({
    peer,
    consumers,
    volume,
    onVolumeChange
}: {
    peer: { id: string, username: string, isMicMuted?: boolean, isDeafened?: boolean },
    consumers: any[],
    volume: number,
    onVolumeChange: (id: string, vol: number) => void
}) {
    const peerConsumers = consumers.filter(c => c.peerId === peer.id);
    const hasVideo = peerConsumers.some(c => c.kind === 'video' && !c.appData?.isScreen);
    const audioConsumer = peerConsumers.find(c => c.kind === 'audio' && !c.appData?.isScreen && !c.appData?.isDjMusic);

    const rawIsSpeaking = useAudioLevel(audioConsumer?.stream || null);
    const isSpeaking = rawIsSpeaking && !peer.isMicMuted;

    const [showVolume, setShowVolume] = useState(false);
    const hasScreen = peerConsumers.some(c => c.appData?.isScreen);

    return (
        <div
            className={`user-item ${isSpeaking ? 'speaking' : ''}`}
            onMouseEnter={() => setShowVolume(true)}
            onMouseLeave={() => setShowVolume(false)}
        >
            <Avatar name={peer.username} size="sm" />
            <div className="user-info-col" style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="user-name">{peer.username}</span>
                    <div className="user-status-icons">
                        <span className={`status-icon ${peer.isMicMuted ? 'muted' : ''}`} title={peer.isMicMuted ? 'Mikrofon Kapalı' : 'Mikrofon Açık'}>
                            {peer.isMicMuted ? <MicOffIcon size={16} /> : (audioConsumer ? <MicIcon size={16} /> : <MicOffIcon size={16} style={{ opacity: 0.5 }} />)}
                        </span>
                        <span className={`status-icon ${peer.isDeafened ? 'muted' : ''}`} title={peer.isDeafened ? 'Ses Kapalı' : 'Ses Açık'}>
                            {peer.isDeafened ? <HeadphonesOffIcon size={16} /> : <HeadphonessIcon size={16} />}
                        </span>
                        {hasVideo &&
                            <span className="status-icon" title="Kamera Açık">
                                <VideoIcon size={16} />
                            </span>
                        }
                        {hasScreen &&
                            <span className="status-icon user-sharing" title="Ekran Paylaşıyor">
                                <MonitorIcon size={15} />
                            </span>
                        }
                    </div>
                </div>
                {(showVolume || volume !== 100) && audioConsumer && (
                    <div className="user-volume-control" onClick={e => e.stopPropagation()} style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ fontSize: '0.7rem' }}>🔊</span>
                        <input
                            type="range"
                            min="0"
                            max="100"
                            value={volume}
                            onChange={(e) => onVolumeChange(peer.id, Number(e.target.value))}
                            style={{ width: '100%', height: '4px' }}
                            title={`Ses Seviyesi: ${volume}%`}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

export default App;
