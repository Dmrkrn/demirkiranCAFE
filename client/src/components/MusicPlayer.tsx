import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    MusicIcon,
    PlayIcon,
    PauseIcon,
    SkipForwardIcon,
    StopIcon,
    VolumeIcon,
    VolumeMuteIcon,
    SearchIcon,
    PlusIcon,
    GripIcon,
    CloseIcon,
    SpinnerIcon,
} from './Icons';
import './MusicPlayer.css';

interface RemoteDjPeer {
    id: string;
    username: string;
    appTitle?: string;
}

interface MusicPlayerProps {
    socket: any;
    request: <T, R>(event: string, data?: T) => Promise<R>;
    isDeafened?: boolean;
    speakerId?: string;
    onMusicVolumeChange?: (volume: number, isMuted: boolean) => void;
    djVolume?: number;
    djMuted?: boolean;
    onDjVolumeChange?: (volume: number, isMuted: boolean) => void;
    isDjActive?: boolean;
    activeDjApp?: { pid: number; processName: string; title: string; active: boolean; hasAudioSession: boolean } | null;
    availableDjApps?: { pid: number; processName: string; title: string; active: boolean; hasAudioSession: boolean }[];
    isLoadingDjApps?: boolean;
    djError?: string | null;
    remoteDjPeers?: RemoteDjPeer[];
    onRefreshDjApps?: () => void;
    onStartDj?: (app: { pid: number; processName: string; title: string; active: boolean; hasAudioSession: boolean }) => void;
    onStopDj?: () => void;
}

interface NowPlaying {
    title: string;
    url: string;
    thumbnail?: string;
    requestedBy: string;
    startedAt: number;
    streamUrl?: string;
    alternativeUrls?: string[];
}

interface QueueItem {
    url: string;
    title: string;
    duration?: string;
    requestedBy: string;
    streamUrl?: string;
}

function DjHeadphonesIcon({ size = 14 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
            <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
        </svg>
    );
}

function DjRefreshIcon({ size = 14 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="23 4 23 10 17 10" />
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </svg>
    );
}

function isSoundCloudUrl(url: string): boolean {
    try {
        const u = new URL(url.trim());
        const host = u.hostname.replace(/^www\./, '').toLowerCase();
        return host === 'soundcloud.com' || host === 'on.soundcloud.com' || host === 'm.soundcloud.com';
    } catch {
        return false;
    }
}

function extractVideoId(url: string): string | null {
    try {
        const u = new URL(url);
        if (u.hostname.includes('youtu.be')) {
            return u.pathname.slice(1).split('/')[0] || null;
        }
        if (u.hostname.includes('youtube.com') || u.hostname.includes('youtube-nocookie.com')) {
            const embedMatch = u.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
            if (embedMatch) {
                return embedMatch[1];
            }
            return u.searchParams.get('v');
        }
    } catch { }
    return null;
}

export function MusicPlayer({
    socket,
    request,
    isDeafened = false,
    speakerId,
    onMusicVolumeChange,
    djVolume = 100,
    djMuted = false,
    onDjVolumeChange,
    isDjActive = false,
    activeDjApp = null,
    availableDjApps = [],
    isLoadingDjApps = false,
    djError = null,
    remoteDjPeers = [],
    onRefreshDjApps,
    onStartDj,
    onStopDj,
}: MusicPlayerProps) {
    const [nowPlaying, setNowPlaying] = useState<NowPlaying | null>(null);
    const [queue, setQueue] = useState<QueueItem[]>([]);

    const [isPlaying, setIsPlaying] = useState(false);
    // Persist Volume check
    const [localVolume, setLocalVolume] = useState(() => {
        const stored = localStorage.getItem('musicBotVolume');
        return stored ? parseInt(stored) : 70;
    });
    const [localMuted, setLocalMuted] = useState(false);

    // Panel açık/kapalı durumu
    const [isPanelOpen, setIsPanelOpen] = useState(false);
    const [urlInput, setUrlInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    const [useIframeFallback, setUseIframeFallback] = useState(false);
    const [altUrlIndex, setAltUrlIndex] = useState<number>(-1);
    const [selectedDjPid, setSelectedDjPid] = useState<number | ''>('');

    // Sürükleme (drag) state'leri
    const [panelPos, setPanelPos] = useState({ x: 200, y: 150 });
    const isDragging = useRef(false);
    const dragOffset = useRef({ x: 0, y: 0 });

    // Queue Sort Drag n Drop
    const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

    const ytPlayerRef = useRef<any>(null);
    const scWidgetRef = useRef<any>(null);
    const scIframeRef = useRef<HTMLIFrameElement | null>(null);
    const totalPausedDurationRef = useRef<number>(0);

    // ========================
    // Drag İşlemleri
    // ========================
    const handleDragStart = useCallback((e: React.MouseEvent) => {
        isDragging.current = true;
        dragOffset.current = {
            x: e.clientX - panelPos.x,
            y: e.clientY - panelPos.y,
        };
        e.preventDefault();
    }, [panelPos]);

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!isDragging.current) return;
            setPanelPos({
                x: Math.max(0, Math.min(window.innerWidth - 360, e.clientX - dragOffset.current.x)),
                y: Math.max(0, Math.min(window.innerHeight - 100, e.clientY - dragOffset.current.y)),
            });
        };
        const handleMouseUp = () => {
            isDragging.current = false;
        };
        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, []);

    // ========================
    // YouTube IFrame API & HTML5 Audio
    // ========================
    const audioRef = useRef<HTMLAudioElement | null>(null);

    // YouTube IFrame & SoundCloud Widget API script'lerini yükle
    useEffect(() => {
        if (!(window as any).YT) {
            const tag = document.createElement('script');
            tag.src = 'https://www.youtube.com/iframe_api';
            document.head.appendChild(tag);
        }
        if (!(window as any).SC?.Widget && !document.getElementById('sc-widget-api-script')) {
            const scTag = document.createElement('script');
            scTag.id = 'sc-widget-api-script';
            scTag.src = 'https://w.soundcloud.com/player/api.js';
            document.head.appendChild(scTag);
        }
    }, []);

    // Panel açıldığında DJ uygulama listesini tazele
    useEffect(() => {
        if (isPanelOpen) {
            onRefreshDjApps?.();
        }
    }, [isPanelOpen, onRefreshDjApps]);

    // Uygulama listesi güncellendiğinde geçerli bir varsayılan seçili uygulama tut
    useEffect(() => {
        if (availableDjApps.length === 0) {
            setSelectedDjPid('');
            return;
        }
        const stillExists = availableDjApps.some((a) => a.pid === selectedDjPid);
        if (!stillExists) {
            setSelectedDjPid(availableDjApps[0].pid);
        }
    }, [availableDjApps, selectedDjPid]);

    // Şarkı değiştiğinde fallback ve alternatif indeksini sıfırla
    useEffect(() => {
        setUseIframeFallback(false);
        setAltUrlIndex(-1);
    }, [nowPlaying?.url]);

    // Şarkı değiştiğinde oynatıcıları güncelle
    useEffect(() => {
        const stopAllPlayers = () => {
            if (ytPlayerRef.current) {
                try { ytPlayerRef.current.destroy(); } catch { }
                ytPlayerRef.current = null;
            }
            if (scWidgetRef.current) {
                try {
                    const SC = (window as any).SC;
                    if (SC?.Widget?.Events) {
                        scWidgetRef.current.unbind(SC.Widget.Events.READY);
                        scWidgetRef.current.unbind(SC.Widget.Events.PLAY);
                        scWidgetRef.current.unbind(SC.Widget.Events.PAUSE);
                        scWidgetRef.current.unbind(SC.Widget.Events.FINISH);
                        scWidgetRef.current.unbind(SC.Widget.Events.ERROR);
                    }
                    scWidgetRef.current.pause?.();
                } catch { }
                scWidgetRef.current = null;
            }
            if (scIframeRef.current && scIframeRef.current.src !== 'about:blank') {
                scIframeRef.current.src = 'about:blank';
            }
            if (audioRef.current) {
                // Şarkı bittiğinde src temizlendiği için "akış kesildi" (onerror) tetiklenmemeli
                audioRef.current.onerror = null;
                audioRef.current.onended = null;
                audioRef.current.pause();
                audioRef.current.src = '';
            }
        };

        if (!nowPlaying) {
            stopAllPlayers();
            setIsPlaying(false);
            return;
        }

        const activePlaybackUrl =
            altUrlIndex >= 0 && nowPlaying.alternativeUrls && nowPlaying.alternativeUrls[altUrlIndex]
                ? nowPlaying.alternativeUrls[altUrlIndex]
                : nowPlaying.url;

        // 0. SoundCloud Widget API Modu
        if (isSoundCloudUrl(activePlaybackUrl)) {
            if (ytPlayerRef.current) {
                try { ytPlayerRef.current.destroy(); } catch { }
                ytPlayerRef.current = null;
            }
            if (audioRef.current) {
                audioRef.current.onerror = null;
                audioRef.current.pause();
                audioRef.current.src = '';
            }

            let cancelled = false;
            const setupScWidget = () => {
                if (cancelled || !scIframeRef.current) return;
                const SC = (window as any).SC;
                if (!SC?.Widget) return;

                const embedSrc = `https://w.soundcloud.com/player/?url=${encodeURIComponent(activePlaybackUrl)}&auto_play=true&buying=false&liking=false&download=false&sharing=false&show_artwork=false&show_comments=false&show_playcount=false&show_user=false`;
                scIframeRef.current.src = embedSrc;

                const widget = SC.Widget(scIframeRef.current);
                scWidgetRef.current = widget;

                widget.bind(SC.Widget.Events.READY, () => {
                    if (cancelled) return;
                    const mutedNow = localMuted || isDeafened || localVolume === 0;
                    widget.setVolume(mutedNow ? 0 : localVolume);
                    if (nowPlaying.startedAt) {
                        const elapsedMs = Date.now() - nowPlaying.startedAt - totalPausedDurationRef.current;
                        if (elapsedMs > 2500) {
                            widget.seekTo(elapsedMs);
                        }
                    }
                    widget.play();
                });
                widget.bind(SC.Widget.Events.PLAY, () => {
                    if (!cancelled) setIsPlaying(true);
                });
                widget.bind(SC.Widget.Events.PAUSE, () => {
                    if (!cancelled) setIsPlaying(false);
                });
                widget.bind(SC.Widget.Events.FINISH, () => {
                    if (!cancelled && socket && nowPlaying?.url) {
                        socket.emit('music-ended', { url: nowPlaying.url });
                    }
                });
                widget.bind(SC.Widget.Events.ERROR, () => {
                    if (!cancelled) {
                        setStatusMessage('⚠️ SoundCloud parçası çalınamadı, atlamak için "⏭" tuşuna basın.');
                        setTimeout(() => setStatusMessage(''), 5000);
                    }
                });
            };

            if ((window as any).SC?.Widget) {
                setupScWidget();
            } else {
                const scScript = document.getElementById('sc-widget-api-script');
                scScript?.addEventListener('load', setupScWidget, { once: true });
            }

            return () => {
                cancelled = true;
            };
        }

        // SoundCloud değilse SC iframe'i sıfırla
        if (scWidgetRef.current || (scIframeRef.current && scIframeRef.current.src !== 'about:blank')) {
            if (scIframeRef.current) scIframeRef.current.src = 'about:blank';
            scWidgetRef.current = null;
        }

        // 1. HTML5 Audio Proxy Modu (Yalnızca asıl URL deneniyorken ve streamUrl varsa)
        if (altUrlIndex < 0 && nowPlaying.streamUrl && !useIframeFallback) {
            // IFrame varsa yok et
            if (ytPlayerRef.current) {
                try { ytPlayerRef.current.destroy(); } catch { }
                ytPlayerRef.current = null;
            }

            // Backend Proxy URL'sini oluştur
            const serverUrl = socket?.io?.uri || 'https://cafe.cagridemirkiran.com';
            const proxyStreamUrl = `${serverUrl}/music/stream?url=${encodeURIComponent(nowPlaying.streamUrl)}`;

            if (!audioRef.current) {
                audioRef.current = new Audio();
            }

            const audio = audioRef.current;
            const isNewSrc = audio.src !== proxyStreamUrl;
            if (isNewSrc) {
                audio.onerror = null;
                audio.src = proxyStreamUrl;
            }

            audio.crossOrigin = "anonymous";
            audio.volume = localMuted || isDeafened ? 0 : localVolume / 100;
            if (speakerId && speakerId !== 'default' && (audio as any).setSinkId) {
                (audio as any).setSinkId(speakerId).catch(() => {});
            }

            const applySeek = () => {
                if (!nowPlaying.startedAt) return;
                const elapsed = (Date.now() - nowPlaying.startedAt - totalPausedDurationRef.current) / 1000;
                if (elapsed > 2) {
                    const maxDur = Number.isFinite(audio.duration) && audio.duration > 2 ? audio.duration - 1 : elapsed;
                    audio.currentTime = Math.min(elapsed, maxDur);
                }
            };

            if (audio.readyState >= 1) {
                applySeek();
            } else {
                audio.addEventListener('loadedmetadata', applySeek, { once: true });
            }

            audio.onended = () => {
                if (socket && nowPlaying?.url) socket.emit('music-ended', { url: nowPlaying.url });
            };
            audio.onplay = () => setIsPlaying(true);
            audio.onpause = () => setIsPlaying(false);
            audio.onerror = (e) => {
                if (!audio.src || audio.src === window.location.href) return;
                console.error("HTML5 Audio Error fallback to IFrame", e);
                setStatusMessage('⚠️ Ses akışı kesildi, IFrame\'e geçiliyor...');
                setTimeout(() => setStatusMessage(''), 3000);
                setUseIframeFallback(true);
            };

            const playPromise = audio.play();
            if (playPromise !== undefined) {
                playPromise.catch(err => {
                    if (err.name === 'AbortError') {
                        console.debug('Audio play aborted due to change');
                    } else {
                        console.warn("Audio play blocked", err);
                        setStatusMessage('⚠️ Otomatik oynatma engellendi, oynat tuşuna basın.');
                        setTimeout(() => setStatusMessage(''), 3000);
                    }
                });
            }

            setIsPlaying(true);
            return;
        }

        // 2. YouTube IFrame Modu
        if (audioRef.current) {
            audioRef.current.onerror = null;
            audioRef.current.pause();
            audioRef.current.src = '';
        }

        const videoId = extractVideoId(activePlaybackUrl);
        if (!videoId) return;

        const createPlayer = () => {
            if (ytPlayerRef.current) {
                try { ytPlayerRef.current.destroy(); } catch { }
                ytPlayerRef.current = null;
            }

            ytPlayerRef.current = new (window as any).YT.Player('yt-music-player', {
                height: '140',
                width: '100%',
                videoId: videoId,
                host: 'https://www.youtube.com', // YouTube IFrame API kimlik/referer uyumluluğu için standart domain
                playerVars: {
                    autoplay: 1, controls: 1, modestbranding: 1,
                    rel: 0, playsinline: 1, enablejsapi: 1,
                    origin: window.location.origin,
                },
                events: {
                    onReady: (event: any) => {
                        // Electron production fix: YT.Player tarafından oluşturulan iframe'e
                        // gerekli 'allow' özelliklerini enjekte et
                        try {
                            const iframe = document.querySelector('#yt-music-player iframe, iframe#yt-music-player') as HTMLIFrameElement;
                            if (iframe) {
                                iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                                iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                            }
                        } catch { }

                        event.target.setVolume(localVolume);
                        if (localMuted || isDeafened || localVolume === 0) {
                            event.target.mute();
                        } else {
                            event.target.unMute();
                        }
                        event.target.playVideo();
                        setIsPlaying(true);
                        if (nowPlaying?.startedAt) {
                            const elapsed = (Date.now() - nowPlaying.startedAt - totalPausedDurationRef.current) / 1000;
                            if (elapsed > 2) event.target.seekTo(elapsed, true);
                        }
                    },
                    onStateChange: (event: any) => {
                        const YT = (window as any).YT;
                        if (event.data === YT.PlayerState.ENDED) {
                            if (socket && nowPlaying?.url) socket.emit('music-ended', { url: nowPlaying.url });
                        } else if (event.data === YT.PlayerState.PLAYING) {
                            setIsPlaying(true);
                        } else if (event.data === YT.PlayerState.PAUSED) {
                            setIsPlaying(false);
                        }
                    },
                    onError: (event: any) => {
                        const errorCode = event.data;
                        console.error('YouTube Player Error:', errorCode);

                        // Telif/Gömme (100, 101, 150, 153) hatasında varsa sıradaki gömülebilir alternatifi dene
                        const nextAltIdx = altUrlIndex + 1;
                        if (
                            (errorCode === 100 || errorCode === 101 || errorCode === 150 || errorCode === 153) &&
                            nowPlaying?.alternativeUrls &&
                            nextAltIdx < nowPlaying.alternativeUrls.length
                        ) {
                            setStatusMessage('🔄 Gömme kısıtlı sürüm atlandı, alternatif sürüm deneniyor...');
                            setAltUrlIndex(nextAltIdx);
                            return;
                        }

                        // Kullanıcıya neden atlandığını göster
                        const errorMessages: Record<number, string> = {
                            2: '❌ Geçersiz video ID\'si',
                            5: '❌ HTML5 oynatıcı hatası',
                            100: '❌ Bu video bulunamadı veya kaldırılmış',
                            101: '⚠️ Video sahibi gömmeye izin vermiyor, atlamak için "⏭" tuşuna basın.',
                            150: '⚠️ Video sahibi gömmeye izin vermiyor, atlamak için "⏭" tuşuna basın.',
                            153: '⚠️ YouTube oynatıcı kimlik hatası, atlamak için "⏭" tuşuna basın.',
                        };
                        setStatusMessage(errorMessages[errorCode] || `❌ YouTube Hatası: ${errorCode}`);
                        setTimeout(() => setStatusMessage(''), 5000);
                    },
                },
            });
        };

        if ((window as any).YT && (window as any).YT.Player) {
            createPlayer();
        } else {
            (window as any).onYouTubeIframeAPIReady = createPlayer;
        }
    }, [nowPlaying?.url, nowPlaying?.streamUrl, nowPlaying?.startedAt, useIframeFallback, altUrlIndex]);

    // Ses seviyesi ve mute kontrolü
    useEffect(() => {
        const isMuted = localMuted || isDeafened || localVolume === 0;

        // Save local setting to persist
        localStorage.setItem('musicBotVolume', localVolume.toString());
        onMusicVolumeChange?.(localVolume, isMuted);

        // IFrame Volume
        if (ytPlayerRef.current && typeof ytPlayerRef.current.setVolume === 'function') {
            ytPlayerRef.current.setVolume(localVolume);
            if (isMuted) {
                ytPlayerRef.current.mute();
            } else {
                ytPlayerRef.current.unMute();
            }
        }

        // SoundCloud Widget Volume
        if (scWidgetRef.current && typeof scWidgetRef.current.setVolume === 'function') {
            try {
                scWidgetRef.current.setVolume(isMuted ? 0 : localVolume);
            } catch { }
        }

        // HTML5 Audio Volume
        if (audioRef.current) {
            audioRef.current.volume = isMuted ? 0 : localVolume / 100;
        }
    }, [localVolume, localMuted, isDeafened, onMusicVolumeChange]);

    // Seçili hoparlör değiştiğinde müzik sesini yönlendir
    useEffect(() => {
        if (audioRef.current && speakerId && speakerId !== 'default' && (audioRef.current as any).setSinkId) {
            (audioRef.current as any).setSinkId(speakerId).catch(() => {});
        }
    }, [speakerId]);

    // ========================
    // Socket Events
    // ========================
    useEffect(() => {
        if (!socket) return;

        const handleNowPlaying = (data: { nowPlaying: NowPlaying | null, isPaused: boolean }) => {
            setNowPlaying(data.nowPlaying);
            const shouldPlay = !!data.nowPlaying && !data.isPaused;
            setIsPlaying(shouldPlay);

            // IFrame Sync
            if (ytPlayerRef.current) {
                try {
                    if (shouldPlay && typeof ytPlayerRef.current.playVideo === 'function') {
                        ytPlayerRef.current.playVideo();
                    } else if (!shouldPlay && data.nowPlaying && typeof ytPlayerRef.current.pauseVideo === 'function') {
                        ytPlayerRef.current.pauseVideo();
                    }
                } catch { }
            }

            // SoundCloud Sync
            if (scWidgetRef.current) {
                try {
                    if (shouldPlay && typeof scWidgetRef.current.play === 'function') {
                        scWidgetRef.current.play();
                    } else if (!shouldPlay && data.nowPlaying && typeof scWidgetRef.current.pause === 'function') {
                        scWidgetRef.current.pause();
                    }
                } catch { }
            }

            // HTML5 Audio Sync
            if (audioRef.current && audioRef.current.src) {
                try {
                    if (shouldPlay) {
                        const playPromise = audioRef.current.play();
                        if (playPromise !== undefined) {
                            playPromise.catch(err => {
                                if (err.name !== 'AbortError') console.warn(err);
                            });
                        }
                    } else {
                        audioRef.current.pause();
                    }
                } catch { }
            }
        };

        const handleQueueUpdate = (data: { queue: QueueItem[] }) => {
            setQueue(data.queue || []);
        };

        socket.on('music-now-playing', handleNowPlaying);
        socket.on('music-queue-update', handleQueueUpdate);

        request<any, any>('music-queue').then((data: any) => {
            if (data) {
                setNowPlaying(data.nowPlaying);
                setQueue(data.queue || []);
                setIsPlaying(!!data.nowPlaying && !data.isPaused);
                totalPausedDurationRef.current = data.totalPausedDuration || 0;
            }
        }).catch(() => { });

        return () => {
            socket.off('music-now-playing', handleNowPlaying);
            socket.off('music-queue-update', handleQueueUpdate);
        };
    }, [socket, request]);

    // ========================
    // Actions
    // ========================
    const handlePlayRequest = useCallback(async () => {
        if (!urlInput.trim()) return;
        setIsLoading(true);
        setStatusMessage('🔍 Şarkı aranıyor...');
        try {
            const result = await request<{ url: string }, any>('music-play', { url: urlInput.trim() });
            setStatusMessage(result?.message || '');
            setUrlInput('');
        } catch {
            setStatusMessage('❌ Şarkı çalınamadı');
        }
        setIsLoading(false);
        setTimeout(() => setStatusMessage(''), 5000);
    }, [urlInput, request]);

    const handleSkip = useCallback(async () => {
        const result = await request<any, any>('music-skip');
        setStatusMessage(result?.message || '');
        setTimeout(() => setStatusMessage(''), 3000);
    }, [request]);

    const handleRemove = useCallback(async (index: number) => {
        const result = await request<{ index: number }, any>('music-remove', { index });
        setStatusMessage(result?.message || '');
        setTimeout(() => setStatusMessage(''), 3000);
    }, [request]);

    const handleSort = useCallback(async (oldIndex: number, newIndex: number) => {
        if (oldIndex === newIndex) return;

        // Optimistic UI Update so visual drag finishes immediately without lag
        const newD = [...queue];
        const [movedItem] = newD.splice(oldIndex, 1);
        newD.splice(newIndex, 0, movedItem);
        setQueue(newD);

        const result = await request<{ oldIndex: number, newIndex: number }, any>('music-move', { oldIndex, newIndex });
        if (result?.message) setStatusMessage(result.message);
        setTimeout(() => setStatusMessage(''), 3000);
    }, [queue, request]);

    const handleStop = useCallback(async () => {
        const result = await request<any, any>('music-stop');
        setStatusMessage(result?.message || '');
        setTimeout(() => setStatusMessage(''), 3000);
    }, [request]);

    const togglePlayPause = useCallback(async () => {
        if (!nowPlaying) return;
        if (ytPlayerRef.current) {
            try {
                if (isPlaying) { ytPlayerRef.current.pauseVideo(); } else { ytPlayerRef.current.playVideo(); }
            } catch { }
        }
        if (scWidgetRef.current) {
            try {
                if (isPlaying) { scWidgetRef.current.pause(); } else { scWidgetRef.current.play(); }
            } catch { }
        }
        if (audioRef.current && audioRef.current.src) {
            try {
                if (isPlaying) { audioRef.current.pause(); } else { audioRef.current.play().catch(() => { }); }
            } catch { }
        }
        await request<any, any>('music-pause');
        setIsPlaying(!isPlaying);
    }, [isPlaying, nowPlaying, request]);

    // ========================
    // Render
    // ========================
    const thumbUrl = nowPlaying
        ? (nowPlaying.thumbnail || (extractVideoId(nowPlaying.url) ? `https://i.ytimg.com/vi/${extractVideoId(nowPlaying.url)}/hqdefault.jpg` : ''))
        : '';

    const hasDjStream = isDjActive || remoteDjPeers.length > 0;
    const hasAnyAudio = !!nowPlaying || hasDjStream;
    const sidebarSubText = nowPlaying
        ? nowPlaying.title
        : isDjActive
            ? `🎧 DJ: ${activeDjApp?.title || 'Uygulama'}`
            : remoteDjPeers.length > 0
                ? `🎧 ${remoteDjPeers[0].username} (DJ)`
                : '';
    const isDesktopWin = typeof window !== 'undefined' && window.electronAPI?.platform === 'win32';
    const selectedDjApp = availableDjApps.find((a) => a.pid === selectedDjPid) || availableDjApps[0] || null;

    return (
        <>
            {/* Sidebar Butonu */}
            <button
                type="button"
                className={`nav-item music-nav-btn ${isPanelOpen ? 'active' : ''} ${hasAnyAudio ? 'has-music' : ''}`}
                onClick={() => setIsPanelOpen(!isPanelOpen)}
                title={sidebarSubText || 'Müzik Botu'}
            >
                <span className="nav-icon-box">
                    <MusicIcon size={16} />
                </span>
                <span className="music-nav-text">
                    <span className="music-nav-label">Müzik Botu</span>
                    {sidebarSubText && <span className="music-nav-sub">{sidebarSubText}</span>}
                </span>
                {hasAnyAudio && (
                    <span className={`music-eq ${isPlaying || hasDjStream ? 'playing' : 'paused'}`} aria-hidden="true">
                        <i />
                        <i />
                        <i />
                    </span>
                )}
            </button>

            {/* YouTube & SoundCloud Player - HER ZAMAN DOM'da, asla unmount edilmez */}
            <div style={{ position: 'fixed', top: '-9999px', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden', pointerEvents: 'none' }}>
                <div id="yt-music-player"></div>
                <iframe
                    ref={scIframeRef}
                    id="sc-music-player"
                    title="SoundCloud Player"
                    width="100%"
                    height="120"
                    scrolling="no"
                    frameBorder="no"
                    allow="autoplay"
                    referrerPolicy="strict-origin-when-cross-origin"
                    src="about:blank"
                />
            </div>

            {/* Sürüklenebilir Stüdyo Panel */}
            {isPanelOpen && createPortal(
                <div
                    className="music-panel"
                    style={{
                        left: panelPos.x,
                        top: panelPos.y,
                    }}
                >
                    {/* Başlık Çubuğu (Sürükle + Kapat) */}
                    <div
                        className="music-panel-header"
                        onMouseDown={handleDragStart}
                    >
                        <div className="music-panel-title-wrap">
                            <span className="music-panel-title-icon">
                                <MusicIcon size={15} />
                            </span>
                            <span className="music-panel-title">Müzik Botu</span>
                            {nowPlaying && (
                                <span className={`music-live-badge ${isPlaying ? 'playing' : ''}`}>
                                    {isPlaying ? 'CANLI' : 'DURAKLATILDI'}
                                </span>
                            )}
                        </div>
                        <div className="music-panel-header-controls" onMouseDown={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={() => setIsPanelOpen(false)}
                                className="panel-ctrl-btn close"
                                title="Alta Al"
                            >
                                <CloseIcon size={15} />
                            </button>
                        </div>
                    </div>

                    {/* Hero Now Playing Kartı */}
                    <div className={`music-hero-card ${nowPlaying ? 'has-track' : 'empty'}`}>
                        {nowPlaying ? (
                            <>
                                {thumbUrl && (
                                    <div
                                        className="music-hero-backdrop"
                                        style={{ backgroundImage: `url(${thumbUrl})` }}
                                    />
                                )}
                                <div className="music-hero-content">
                                    <div className="music-hero-thumb">
                                        {thumbUrl ? (
                                            <img src={thumbUrl} alt={nowPlaying.title} />
                                        ) : (
                                            <MusicIcon size={22} />
                                        )}
                                    </div>
                                    <div className="music-hero-meta">
                                        <div className="music-panel-track-title" title={nowPlaying.title}>
                                            {nowPlaying.title}
                                        </div>
                                        <div className="music-hero-footer">
                                            <span className="music-panel-track-requester">
                                                Ekleyen: {nowPlaying.requestedBy}
                                            </span>
                                            <div className="music-transport">
                                                <button
                                                    type="button"
                                                    onClick={togglePlayPause}
                                                    className="transport-btn primary"
                                                    title={isPlaying ? 'Duraklat' : 'Oynat'}
                                                >
                                                    {isPlaying ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleSkip}
                                                    className="transport-btn"
                                                    title="Sonraki Şarkı"
                                                >
                                                    <SkipForwardIcon size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleStop}
                                                    className="transport-btn danger"
                                                    title="Durdur ve Temizle"
                                                >
                                                    <StopIcon size={13} />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </>
                        ) : (
                            <div className="music-hero-empty">
                                <div className="music-hero-empty-icon">
                                    <MusicIcon size={20} />
                                </div>
                                <div className="music-hero-empty-text">
                                    <strong>Şu an bir şey çalmıyor</strong>
                                    <span>Odadaki herkesle senkron müzik dinle</span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Şarkı Ekle */}
                    <div className="music-panel-input-wrap">
                        <div className="music-panel-input">
                            <SearchIcon size={15} className="music-input-icon" />
                            <input
                                type="text"
                                placeholder="Şarkı adı veya YouTube linki..."
                                value={urlInput}
                                onChange={(e) => setUrlInput(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handlePlayRequest()}
                                disabled={isLoading}
                            />
                            <button
                                type="button"
                                onClick={handlePlayRequest}
                                disabled={isLoading || !urlInput.trim()}
                                className="music-add-btn"
                            >
                                {isLoading ? (
                                    <SpinnerIcon size={15} />
                                ) : (
                                    <>
                                        <PlusIcon size={14} />
                                        <span>Ekle</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>

                    {statusMessage && <div className="music-panel-status">{statusMessage}</div>}

                    {/* Volume */}
                    <div className="music-panel-volume">
                        <button
                            type="button"
                            onClick={() => setLocalMuted(!localMuted)}
                            className={`panel-ctrl-btn ${localMuted || isDeafened ? 'muted' : ''}`}
                            title={localMuted ? 'Sesi Aç' : 'Sesi Kapat'}
                        >
                            {localMuted || isDeafened || localVolume === 0 ? (
                                <VolumeMuteIcon size={16} />
                            ) : (
                                <VolumeIcon size={16} />
                            )}
                        </button>
                        <input
                            type="range" min="0" max="100"
                            value={localVolume}
                            onChange={(e) => setLocalVolume(parseInt(e.target.value))}
                            className="music-volume-slider"
                        />
                        <span className="volume-value">{localVolume}%</span>
                    </div>

                    {/* Queue */}
                    {queue.length > 0 && (
                        <div className="music-panel-queue">
                            <div className="music-panel-queue-header">
                                <span className="music-panel-queue-label">Sıradaki Şarkılar</span>
                                <span className="music-queue-count">{queue.length}</span>
                            </div>
                            <div className="music-panel-queue-list">
                                {queue.map((item, i) => (
                                    <div
                                        key={`${i}-${item.title}`}
                                        className={`music-panel-queue-item ${draggingIndex === i ? 'dragging' : ''} ${dragOverIndex === i ? 'drag-over' : ''}`}
                                        draggable
                                        onDragStart={(e) => {
                                            setDraggingIndex(i);
                                            // required for firefox 
                                            e.dataTransfer.setData('text/plain', i.toString());
                                            e.dataTransfer.effectAllowed = 'move';
                                        }}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            e.dataTransfer.dropEffect = 'move';
                                            if (dragOverIndex !== i) setDragOverIndex(i);
                                        }}
                                        onDragLeave={(e) => {
                                            e.preventDefault();
                                            if (dragOverIndex === i) setDragOverIndex(null);
                                        }}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            if (draggingIndex !== null && draggingIndex !== i) {
                                                handleSort(draggingIndex, i);
                                            }
                                            setDraggingIndex(null);
                                            setDragOverIndex(null);
                                        }}
                                        onDragEnd={() => {
                                            setDraggingIndex(null);
                                            setDragOverIndex(null);
                                        }}
                                    >
                                        <span className="queue-idx">{i + 1}</span>
                                        <div className="queue-info">
                                            <span className="queue-name" title={item.title}>{item.title}</span>
                                            <span className="queue-by">{item.requestedBy}</span>
                                        </div>
                                        <div className="queue-actions">
                                            <button
                                                type="button"
                                                onClick={() => handleRemove(i)}
                                                className="queue-remove-btn"
                                                title="Kuyruktan Çıkar"
                                            >
                                                <CloseIcon size={13} />
                                            </button>
                                            <div
                                                className="queue-drag-handle"
                                                title="Tut ve sürükle"
                                            >
                                                <GripIcon size={14} />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* DJ Modu Alt Paneli (Yalnızca seçili uygulama sesini odaya ver) */}
                    <div className="dj-panel-section">
                        <div className="dj-panel-header">
                            <div className="dj-panel-title-wrap">
                                <DjHeadphonesIcon size={14} />
                                <span>DJ Modu · Uygulama Sesi</span>
                            </div>
                            {isDjActive ? (
                                <span className="dj-live-pill">YAYINDA</span>
                            ) : remoteDjPeers.length > 0 ? (
                                <span className="dj-live-pill">{remoteDjPeers.length} DJ AKTİF</span>
                            ) : null}
                        </div>

                        {remoteDjPeers.length > 0 && (
                            <>
                                <div className="dj-remote-list">
                                    {remoteDjPeers.map((peer) => (
                                        <div key={peer.id} className="dj-remote-pill" title={`${peer.username}${peer.appTitle ? ' — ' + peer.appTitle : ''}`}>
                                            <span>🎧</span>
                                            <span>
                                                <strong>{peer.username}</strong>
                                                {peer.appTitle ? ` · ${peer.appTitle}` : ' müzik paylaşıyor'}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                                <div className="dj-volume-row">
                                    <span className="dj-volume-label">🎧 DJ Yayını Sesi</span>
                                    <button
                                        type="button"
                                        onClick={() => onDjVolumeChange?.(djVolume, !djMuted)}
                                        className={`panel-ctrl-btn ${djMuted || isDeafened ? 'muted' : ''}`}
                                        title={djMuted ? 'DJ Sesini Aç' : 'DJ Sesini Kapat'}
                                    >
                                        {djMuted || isDeafened || djVolume === 0 ? (
                                            <VolumeMuteIcon size={15} />
                                        ) : (
                                            <VolumeIcon size={15} />
                                        )}
                                    </button>
                                    <input
                                        type="range"
                                        min="0"
                                        max="200"
                                        value={djMuted ? 0 : djVolume}
                                        onChange={(e) => onDjVolumeChange?.(parseInt(e.target.value), false)}
                                        className="music-volume-slider"
                                    />
                                    <span className="volume-value">{djMuted ? 0 : djVolume}%</span>
                                </div>
                            </>
                        )}

                        {isDesktopWin ? (
                            isDjActive ? (
                                <>
                                    <div className="dj-active-banner">
                                        <div className="dj-active-info" title={activeDjApp?.title || 'Uygulama'}>
                                            <span className="dj-active-dot" />
                                            <span className="dj-active-name">
                                                <strong>{activeDjApp?.title || 'Uygulama'}</strong> paylaşılıyor
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            className="dj-action-btn stop"
                                            onClick={() => onStopDj?.()}
                                        >
                                            <StopIcon size={12} />
                                            <span>Durdur</span>
                                        </button>
                                    </div>
                                    <div className="dj-self-tip">
                                        💡 Uygulamanın sesini kendi bilgisayarında kıssan bile (%3+) odaya dengeli tam ses gider. Tamamen kapatma (%0).
                                    </div>
                                </>
                            ) : (
                                <div className="dj-controls-row">
                                    <select
                                        className="dj-app-select"
                                        value={selectedDjApp?.pid || ''}
                                        onChange={(e) => setSelectedDjPid(Number(e.target.value) || '')}
                                        disabled={isLoadingDjApps || availableDjApps.length === 0}
                                        title={selectedDjApp ? `${selectedDjApp.title} (${selectedDjApp.processName})` : 'Ses uygulaması seç'}
                                    >
                                        {availableDjApps.length === 0 ? (
                                            <option value="">
                                                {isLoadingDjApps ? 'Uygulamalar taranıyor...' : 'Ses çalan uygulama bulunamadı'}
                                            </option>
                                        ) : (
                                            availableDjApps.map((app) => (
                                                <option key={app.pid} value={app.pid}>
                                                    {app.active ? '● ' : ''}{app.title}
                                                </option>
                                            ))
                                        )}
                                    </select>
                                    <button
                                        type="button"
                                        className={`dj-refresh-btn ${isLoadingDjApps ? 'spinning' : ''}`}
                                        onClick={() => onRefreshDjApps?.()}
                                        disabled={isLoadingDjApps}
                                        title="Açık Uygulamaları Yenile"
                                    >
                                        <DjRefreshIcon size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        className="dj-action-btn"
                                        disabled={!selectedDjApp || isLoadingDjApps}
                                        onClick={() => selectedDjApp && onStartDj?.(selectedDjApp)}
                                        title="Seçili uygulamanın sesini yüksek kalite stereo olarak odaya ver"
                                    >
                                        <span>DJ Başlat</span>
                                    </button>
                                </div>
                            )
                        ) : (
                            <div className="dj-hint-muted">
                                DJ uygulaması paylaşımı yalnızca Windows masaüstü uygulamasında desteklenir.
                            </div>
                        )}

                        {djError && <div className="dj-hint-error">⚠️ {djError}</div>}
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}
