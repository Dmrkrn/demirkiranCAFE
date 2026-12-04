import React, { useState, useEffect, useCallback } from 'react';
import {
    MicIcon,
    CameraIcon,
    KeyboardIcon,
    InfoIcon,
    CloseIcon,
    VolumeIcon,
    ExternalLinkIcon,
    ChatIcon,
} from './Icons';
import {
    savePreferredDevice,
    resolvePreferredDeviceId,
    getStoredNumber,
    setStoredNumber,
} from '../utils/deviceStorage';
import { getChatVolume, setChatVolume, playChatSound, playDisconnectSound } from '../utils/sounds';
import logo from '../assets/logo.svg';
import './SettingsPanel.css';

interface SettingsPanelProps {
    isOpen: boolean;
    onClose: () => void;
    onMicChange?: (deviceId: string) => void;
    onSpeakerChange?: (deviceId: string) => void;
    onCameraChange?: (deviceId: string) => void;
    onThresholdChange?: (threshold: number) => void;
    onSpeakerVolumeChange?: (vol: number) => void;
    onChatVolumeChange?: (vol: number) => void;
}

interface MediaDeviceInfo {
    deviceId: string;
    label: string;
    kind: string;
}

export interface Keybinds {
    toggleMic: string;
    toggleSpeaker: string;
    toggleMicLabel?: string;
    toggleSpeakerLabel?: string;
}

// localStorage'dan keybind'leri yükle
export const loadKeybinds = (): Keybinds => {
    try {
        const saved = localStorage.getItem('demirkiran-keybinds');
        if (saved) {
            return JSON.parse(saved);
        }
    } catch (e) {
        console.error('Keybind yüklenemedi:', e);
    }
    return { toggleMic: 'KeyM', toggleSpeaker: 'KeyD' };
};

// Keybind'leri kaydet
const saveKeybinds = (keybinds: Keybinds) => {
    localStorage.setItem('demirkiran-keybinds', JSON.stringify(keybinds));
};

// Tuş kodunu okunabilir formata çevir
const formatKeyCode = (code: string): string => {
    if (code.startsWith('Key')) return code.replace('Key', '');
    if (code.startsWith('Digit')) return code.replace('Digit', '');
    if (code === 'Space') return 'Space';
    if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
    if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
    if (code === 'AltLeft' || code === 'AltRight') return 'Alt';

    // Turkish Q Layout Mappings (Approximate for display)
    if (code === 'Semicolon') return 'Ş';
    if (code === 'Quote') return 'İ';
    if (code === 'BracketLeft') return 'Ğ';
    if (code === 'BracketRight') return 'Ü';
    if (code === 'Comma') return 'Ö';
    if (code === 'Period') return 'Ç';
    if (code === 'Slash') return '.';
    if (code === 'Backslash') return ',';
    if (code === 'Backquote') return '"';
    if (code === 'Equal') return '-';
    if (code === 'Minus') return '*';

    return code;
};

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
    isOpen,
    onClose,
    onMicChange,
    onSpeakerChange,
    onCameraChange,
    onThresholdChange,
    onSpeakerVolumeChange,
    onChatVolumeChange,
}) => {
    const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
    const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
    const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);

    const [selectedMic, setSelectedMic] = useState<string>(() => localStorage.getItem('demirkiran-active-mic') || '');
    const [selectedSpeaker, setSelectedSpeaker] = useState<string>(() => localStorage.getItem('demirkiran-active-speaker') || '');
    const [selectedCamera, setSelectedCamera] = useState<string>(() => localStorage.getItem('demirkiran-active-camera') || '');

    const [micVolume, setMicVolume] = useState<number>(() => getStoredNumber('demirkiran-mic-volume', 100));
    const [speakerVolume, setSpeakerVolume] = useState<number>(() => getStoredNumber('demirkiran-speaker-volume', 100));
    const [chatVolume, setChatVolumeState] = useState<number>(() => getChatVolume());
    const [micThreshold, setMicThreshold] = useState<number>(() => {
        const saved = localStorage.getItem('demirkiran-mic-threshold');
        return saved ? Number(saved) : 10; // Default now 10
    });

    useEffect(() => {
        if (isOpen) {
            setChatVolumeState(getChatVolume());
            setSpeakerVolume(getStoredNumber('demirkiran-speaker-volume', 100));
            setMicVolume(getStoredNumber('demirkiran-mic-volume', 100));
        }
    }, [isOpen]);

    // Test & Visualization State
    const [testStream, setTestStream] = useState<MediaStream | null>(null);
    const [testVolume, setTestVolume] = useState(0);
    const [isTestSpeaking, setIsTestSpeaking] = useState(false);
    const [isLoopbackEnabled, setIsLoopbackEnabled] = useState(false);
    const analyserRef = React.useRef<AnalyserNode | null>(null);
    const animationRef = React.useRef<number | null>(null);
    const audioContextRef = React.useRef<AudioContext | null>(null);
    const loopbackAudioRef = React.useRef<HTMLAudioElement>(null);
    const testStreamRef = React.useRef<MediaStream | null>(null);
    const micThresholdRef = React.useRef<number>(micThreshold);

    useEffect(() => {
        micThresholdRef.current = micThreshold;
    }, [micThreshold]);

    // Keybind state
    const [keybinds, setKeybinds] = useState<Keybinds>(loadKeybinds);
    const [recordingKey, setRecordingKey] = useState<'toggleMic' | 'toggleSpeaker' | null>(null);

    // App Version state
    const [appVersion, setAppVersion] = useState<string>('Bilinmiyor');
    const [activeTab, setActiveTab] = useState<'audio' | 'video' | 'keybinds' | 'about'>('audio');

    useEffect(() => {
        if (!isOpen || recordingKey) return;
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [isOpen, recordingKey, onClose]);

    useEffect(() => {
        if (window.electronAPI && window.electronAPI.getAppVersion) {
            window.electronAPI.getAppVersion().then((ver: string) => setAppVersion(ver));
        }
    }, []);

    // Keybind kaydetme
    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (!recordingKey) return;

        e.preventDefault();
        e.stopPropagation();

        // e.key: Aktif klavye düzenine göre gerçek karakter (Türkçe Q'da Ş, Ğ vs.)
        // e.code: Fiziksel tuş kodu (uIOhook eşleştirmesi için)
        const label = e.key.length === 1 ? e.key.toUpperCase() : e.key;
        const labelKey = `${recordingKey}Label` as keyof Keybinds;

        const newKeybinds = {
            ...keybinds,
            [recordingKey]: e.code,
            [labelKey]: label
        };
        setKeybinds(newKeybinds);
        saveKeybinds(newKeybinds);
        setRecordingKey(null);
    }, [recordingKey, keybinds]);

    useEffect(() => {
        if (recordingKey) {
            window.addEventListener('keydown', handleKeyDown);
            return () => window.removeEventListener('keydown', handleKeyDown);
        }
    }, [recordingKey, handleKeyDown]);

    // Cleanup function for test resources
    const stopTest = useCallback(() => {
        if (animationRef.current) {
            cancelAnimationFrame(animationRef.current);
            animationRef.current = null;
        }
        if (testStreamRef.current) {
            testStreamRef.current.getTracks().forEach(t => t.stop());
            testStreamRef.current = null;
        }
        setTestStream(null);
        if (audioContextRef.current) {
            audioContextRef.current.close().catch(() => { });
            audioContextRef.current = null;
        }
        analyserRef.current = null;
        setIsLoopbackEnabled(false);
        setTestVolume(0);
        setIsTestSpeaking(false);
    }, []);

    const handleSaveAndClose = useCallback(() => {
        stopTest();
        if (selectedMic) {
            const micDev = audioInputs.find(d => d.deviceId === selectedMic);
            savePreferredDevice('mic', selectedMic, micDev?.label);
            onMicChange?.(selectedMic);
        }
        if (selectedSpeaker) {
            const spkDev = audioOutputs.find(d => d.deviceId === selectedSpeaker);
            savePreferredDevice('speaker', selectedSpeaker, spkDev?.label);
            onSpeakerChange?.(selectedSpeaker);
        }
        if (selectedCamera) {
            const camDev = videoInputs.find(d => d.deviceId === selectedCamera);
            savePreferredDevice('camera', selectedCamera, camDev?.label);
        }
        onClose();
    }, [
        stopTest,
        selectedMic,
        selectedSpeaker,
        selectedCamera,
        audioInputs,
        audioOutputs,
        videoInputs,
        onMicChange,
        onSpeakerChange,
        onClose,
    ]);

    // Stop test when closing
    useEffect(() => {
        if (!isOpen) {
            stopTest();
        }
    }, [isOpen, stopTest]);

    // Start Test Stream when Mic Selected and Panel Open
    useEffect(() => {
        if (!isOpen || !selectedMic) return;

        let active = true;

        const startMicTest = async () => {
            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
                animationRef.current = null;
            }
            if (testStreamRef.current) {
                testStreamRef.current.getTracks().forEach(t => t.stop());
                testStreamRef.current = null;
            }
            if (audioContextRef.current) {
                audioContextRef.current.close().catch(() => { });
                audioContextRef.current = null;
            }

            try {
                let stream: MediaStream;
                try {
                    stream = await navigator.mediaDevices.getUserMedia({
                        audio: {
                            ...(selectedMic !== 'default' ? { deviceId: { exact: selectedMic } } : {}),
                            echoCancellation: true,
                            noiseSuppression: true,
                            autoGainControl: true,
                        },
                        video: false,
                    });
                } catch {
                    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
                }

                if (!active) {
                    stream.getTracks().forEach(t => t.stop());
                    return;
                }

                testStreamRef.current = stream;
                setTestStream(stream);

                const audioContext = new AudioContext();
                audioContextRef.current = audioContext;
                const analyser = audioContext.createAnalyser();
                analyser.fftSize = 256;
                const source = audioContext.createMediaStreamSource(stream);
                source.connect(analyser);
                analyserRef.current = analyser;

                const dataArray = new Uint8Array(analyser.frequencyBinCount);

                const analyze = () => {
                    if (!active) return;
                    analyser.getByteFrequencyData(dataArray);
                    const average = dataArray.reduce((sum, value) => sum + value, 0) / dataArray.length;
                    const normalizedVolume = Math.min(100, Math.round((average / 255) * 100));

                    setTestVolume(normalizedVolume);
                    setIsTestSpeaking(normalizedVolume > micThresholdRef.current);

                    animationRef.current = requestAnimationFrame(analyze);
                };
                analyze();

            } catch (err) {
                console.error("Test stream error:", err);
            }
        };

        startMicTest();

        return () => {
            active = false;
            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
                animationRef.current = null;
            }
            if (testStreamRef.current) {
                testStreamRef.current.getTracks().forEach(t => t.stop());
                testStreamRef.current = null;
            }
            if (audioContextRef.current) {
                audioContextRef.current.close().catch(() => { });
                audioContextRef.current = null;
            }
        };
    }, [isOpen, selectedMic]);

    useEffect(() => {
        const loadDevices = async () => {
            try {
                let devices = await navigator.mediaDevices.enumerateDevices();

                const hasMicLabels = devices.some(d => d.kind === 'audioinput' && Boolean(d.label));
                if (!hasMicLabels) {
                    try {
                        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                        audioStream.getTracks().forEach(track => track.stop());
                    } catch (e) {
                        console.warn('Mikrofon izni alınamadı veya cihaz yok:', e);
                    }
                }

                const hasCameraLabels = devices.some(d => d.kind === 'videoinput' && Boolean(d.label));
                if (activeTab === 'video' && !hasCameraLabels) {
                    try {
                        const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
                        videoStream.getTracks().forEach(track => track.stop());
                    } catch (e) {
                        console.warn('Kamera izni alınamadı veya cihaz yok:', e);
                    }
                }

                if (!hasMicLabels || (activeTab === 'video' && !hasCameraLabels)) {
                    devices = await navigator.mediaDevices.enumerateDevices();
                }

                const mics = devices.filter(d => d.kind === 'audioinput').map(d => ({
                    deviceId: d.deviceId,
                    label: d.label || `Mikrofon ${d.deviceId.slice(0, 5)}`,
                    kind: d.kind
                }));
                const speakers = devices.filter(d => d.kind === 'audiooutput').map(d => ({
                    deviceId: d.deviceId,
                    label: d.label || `Hoparlör ${d.deviceId.slice(0, 5)}`,
                    kind: d.kind
                }));
                const cams = devices.filter(d => d.kind === 'videoinput').map(d => ({
                    deviceId: d.deviceId,
                    label: d.label || `Kamera ${d.deviceId.slice(0, 5)}`,
                    kind: d.kind
                }));

                setAudioInputs(mics);
                setAudioOutputs(speakers);
                setVideoInputs(cams);

                const resolvedMic = resolvePreferredDeviceId(mics, 'mic');
                if (resolvedMic) setSelectedMic(resolvedMic);

                const resolvedSpeaker = resolvePreferredDeviceId(speakers, 'speaker');
                if (resolvedSpeaker) {
                    setSelectedSpeaker(resolvedSpeaker);
                    onSpeakerChange?.(resolvedSpeaker);
                }

                const resolvedCamera = resolvePreferredDeviceId(cams, 'camera');
                if (resolvedCamera) setSelectedCamera(resolvedCamera);

            } catch (err) {
                console.error('Cihazlar yüklenemedi:', err);
            }
        };

        if (isOpen) {
            loadDevices();
            navigator.mediaDevices.addEventListener('devicechange', loadDevices);
            return () => {
                navigator.mediaDevices.removeEventListener('devicechange', loadDevices);
            };
        }
    }, [isOpen, activeTab]);

    // Loopback için Hoparlör Seçimi ve srcObject ataması
    useEffect(() => {
        if (isLoopbackEnabled && loopbackAudioRef.current) {
            const audio = loopbackAudioRef.current;

            // Stream ata
            if (testStream && audio.srcObject !== testStream) {
                audio.srcObject = testStream;
            }

            // Hoparlör seçimi
            if (selectedSpeaker && (audio as any).setSinkId) {
                (audio as any).setSinkId(selectedSpeaker)
                    .then(() => console.log('🔊 Loopback hoparlörü ayarlandı:', selectedSpeaker))
                    .catch((e: any) => console.error('❌ Loopback hoparlörü ayarlanamadı:', e));
            }
        }
    }, [isLoopbackEnabled, selectedSpeaker, testStream]);

    if (!isOpen) return null;

    const tabTitles: Record<'audio' | 'video' | 'keybinds' | 'about', string> = {
        audio: 'Ses & Mikrofon',
        video: 'Kamera Ayarları',
        keybinds: 'Kısayol Tuşları',
        about: 'Uygulama Hakkında',
    };

    return (
        <div className="settings-overlay" onClick={() => { stopTest(); onClose(); }}>
            <div className="settings-panel" onClick={(e) => e.stopPropagation()}>
                {/* Loopback Audio Element - sekme değişse bile unmount olmaz */}
                {testStream && isLoopbackEnabled && (
                    <audio
                        ref={loopbackAudioRef}
                        autoPlay
                        playsInline
                        style={{ display: 'none' }}
                    />
                )}

                {/* Sol Sekme Menüsü */}
                <aside className="settings-nav">
                    <div className="settings-nav-header">
                        <h2>Ayarlar</h2>
                    </div>

                    <nav className="settings-nav-list">
                        <button
                            type="button"
                            className={`settings-nav-item ${activeTab === 'audio' ? 'active' : ''}`}
                            onClick={() => setActiveTab('audio')}
                        >
                            <MicIcon size={17} />
                            <span>Ses & Giriş</span>
                        </button>
                        <button
                            type="button"
                            className={`settings-nav-item ${activeTab === 'video' ? 'active' : ''}`}
                            onClick={() => setActiveTab('video')}
                        >
                            <CameraIcon size={17} />
                            <span>Kamera</span>
                        </button>
                        <button
                            type="button"
                            className={`settings-nav-item ${activeTab === 'keybinds' ? 'active' : ''}`}
                            onClick={() => setActiveTab('keybinds')}
                        >
                            <KeyboardIcon size={17} />
                            <span>Kısayollar</span>
                        </button>
                        <button
                            type="button"
                            className={`settings-nav-item ${activeTab === 'about' ? 'active' : ''}`}
                            onClick={() => setActiveTab('about')}
                        >
                            <InfoIcon size={17} />
                            <span>Hakkında</span>
                        </button>
                    </nav>

                    <div className="settings-nav-footer">
                        <button type="button" className="save-btn" onClick={handleSaveAndClose}>
                            Kaydet ve Kapat
                        </button>
                    </div>
                </aside>

                {/* Sağ İçerik Alanı */}
                <section className="settings-body">
                    <header className="settings-header">
                        <h3>{tabTitles[activeTab]}</h3>
                        <button type="button" className="close-btn" onClick={() => { stopTest(); onClose(); }} title="Kapat">
                            <CloseIcon size={16} />
                        </button>
                    </header>

                    <div className="settings-content">
                        {activeTab === 'audio' && (
                            <>
                                {/* Mikrofon Kartı */}
                                <div className="settings-card">
                                    <div className="settings-card-title">
                                        <MicIcon size={16} />
                                        <span>Mikrofon</span>
                                    </div>

                                    <div className="settings-select-wrap">
                                        <select
                                            value={selectedMic}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                const dev = audioInputs.find(d => d.deviceId === val);
                                                setSelectedMic(val);
                                                savePreferredDevice('mic', val, dev?.label);
                                                onMicChange?.(val);
                                            }}
                                            className="settings-select"
                                        >
                                            {audioInputs.map(device => (
                                                <option key={device.deviceId} value={device.deviceId}>
                                                    {device.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Live Mic Test Studio Box */}
                                    <div className="mic-test-box">
                                        <div className="mic-test-header">
                                            <span className="mic-test-label">Canlı Mikrofon Testi</span>
                                            <span className={`mic-test-badge ${isTestSpeaking ? 'active' : ''}`}>
                                                <span className="mic-test-dot" />
                                                {isTestSpeaking ? 'Algılanıyor' : 'Sessiz'}
                                            </span>
                                        </div>

                                        <div className="mic-meter-track">
                                            <div
                                                className={`mic-meter-fill ${isTestSpeaking ? 'speaking' : ''}`}
                                                style={{ width: `${testVolume}%` }}
                                            />
                                            <div
                                                className="mic-threshold-pin"
                                                style={{ left: `${micThreshold}%` }}
                                                title="VAD Eşik Değeri"
                                            />
                                        </div>

                                        <div className="mic-test-actions">
                                            <button
                                                type="button"
                                                onClick={() => setIsLoopbackEnabled(!isLoopbackEnabled)}
                                                className={`loopback-btn ${isLoopbackEnabled ? 'active' : ''}`}
                                            >
                                                {isLoopbackEnabled ? 'Testi Durdur' : 'Sesimi Duy'}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="volume-control">
                                        <span>Giriş Ses Seviyesi</span>
                                        <input
                                            type="range"
                                            min="0"
                                            max="100"
                                            value={micVolume}
                                            onChange={(e) => {
                                                const val = Number(e.target.value);
                                                setMicVolume(val);
                                                setStoredNumber('demirkiran-mic-volume', val);
                                            }}
                                            className="volume-slider"
                                        />
                                        <span className="volume-value">{micVolume}%</span>
                                    </div>

                                    <div className="volume-control">
                                        <span title="Bu seviyenin altındaki sesler iletilmez">Mikrofon Eşik Değeri (VAD)</span>
                                        <input
                                            type="range"
                                            min="1"
                                            max="100"
                                            value={micThreshold}
                                            onChange={(e) => {
                                                const val = Number(e.target.value);
                                                setMicThreshold(val);
                                                localStorage.setItem('demirkiran-mic-threshold', String(val));
                                                onThresholdChange?.(val);
                                            }}
                                            className="volume-slider threshold-slider"
                                        />
                                        <span className="volume-value">{micThreshold}</span>
                                    </div>
                                    <p className="settings-hint">
                                        Çubuk üzerindeki işaretçi eşik değeridir. Ses seviyesi bu çizgiyi geçtiğinde iletilir.
                                    </p>
                                </div>

                                {/* Hoparlör Kartı */}
                                <div className="settings-card">
                                    <div className="settings-card-title">
                                        <VolumeIcon size={16} />
                                        <span>Hoparlör (Çıkış)</span>
                                    </div>

                                    <div className="settings-select-wrap">
                                        <select
                                            value={selectedSpeaker}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                const dev = audioOutputs.find(d => d.deviceId === val);
                                                setSelectedSpeaker(val);
                                                savePreferredDevice('speaker', val, dev?.label);
                                                onSpeakerChange?.(val);
                                            }}
                                            className="settings-select"
                                        >
                                            {audioOutputs.map(device => (
                                                <option key={device.deviceId} value={device.deviceId}>
                                                    {device.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div className="volume-control">
                                        <span>Çıkış Ses Seviyesi</span>
                                        <input
                                            type="range"
                                            min="0"
                                            max="100"
                                            value={speakerVolume}
                                            onChange={(e) => {
                                                const val = Number(e.target.value);
                                                setSpeakerVolume(val);
                                                setStoredNumber('demirkiran-speaker-volume', val);
                                                onSpeakerVolumeChange?.(val);
                                            }}
                                            className="volume-slider"
                                        />
                                        <span className="volume-value">{speakerVolume}%</span>
                                    </div>
                                </div>

                                {/* Bildirim & Sohbet Sesleri Kartı */}
                                <div className="settings-card">
                                    <div className="settings-card-title">
                                        <ChatIcon size={16} />
                                        <span>Bildirim &amp; Sohbet Sesleri</span>
                                    </div>

                                    <div className="volume-control">
                                        <span>Sohbet Bildirim Sesi</span>
                                        <input
                                            type="range"
                                            min="0"
                                            max="100"
                                            value={chatVolume}
                                            onChange={(e) => {
                                                const val = Number(e.target.value);
                                                setChatVolumeState(val);
                                                setChatVolume(val);
                                                onChatVolumeChange?.(val);
                                            }}
                                            className="volume-slider"
                                        />
                                        <span className="volume-value">{chatVolume}%</span>
                                    </div>

                                    <div className="sound-test-row">
                                        <span className="settings-hint">0% yapıldığında sohbet mesajlarında ses çalmaz.</span>
                                        <div className="sound-test-buttons">
                                            <button
                                                type="button"
                                                className="sound-test-btn"
                                                onClick={() => playChatSound(false)}
                                            >
                                                Mesaj Sesini Dene
                                            </button>
                                            <button
                                                type="button"
                                                className="sound-test-btn"
                                                onClick={() => playDisconnectSound()}
                                            >
                                                Düşme Sesini Dene
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}

                        {activeTab === 'video' && (
                            <div className="settings-card">
                                <div className="settings-card-title">
                                    <CameraIcon size={16} />
                                    <span>Kamera Cihazı</span>
                                </div>

                                <div className="settings-select-wrap">
                                    <select
                                        value={selectedCamera}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            const dev = videoInputs.find(d => d.deviceId === val);
                                            setSelectedCamera(val);
                                            savePreferredDevice('camera', val, dev?.label);
                                            onCameraChange?.(val);
                                        }}
                                        className="settings-select"
                                    >
                                        {videoInputs.map(device => (
                                            <option key={device.deviceId} value={device.deviceId}>
                                                {device.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <p className="settings-hint">
                                    Kamera yayın kalitesini oda içerisindeki alt kontrol çubuğundan 720p / 1080p olarak değiştirebilirsiniz.
                                </p>
                            </div>
                        )}

                        {activeTab === 'keybinds' && (
                            <div className="settings-card">
                                <div className="settings-card-title">
                                    <KeyboardIcon size={16} />
                                    <span>Global Kısayol Tuşları</span>
                                </div>
                                <p className="settings-card-desc">
                                    uIOhook altyapısı sayesinde oyun veya başka uygulama tam ekrandayken bile arka planda çalışır.
                                </p>

                                <div className="keybind-list">
                                    <div className="keybind-row">
                                        <div className="keybind-info">
                                            <span className="keybind-label">Mikrofonu Aç / Kapat</span>
                                            <span className="keybind-sub">Anlık mikrofon susturma kısayolu</span>
                                        </div>
                                        <button
                                            type="button"
                                            className={`keybind-btn ${recordingKey === 'toggleMic' ? 'recording' : ''}`}
                                            onClick={() => setRecordingKey('toggleMic')}
                                        >
                                            {recordingKey === 'toggleMic'
                                                ? 'Tuşa basın...'
                                                : keybinds.toggleMicLabel || formatKeyCode(keybinds.toggleMic)}
                                        </button>
                                    </div>

                                    <div className="keybind-row">
                                        <div className="keybind-info">
                                            <span className="keybind-label">Sesi Kapat / Aç (Deaf)</span>
                                            <span className="keybind-sub">Gelen tüm oda ve müzik sesini susturur</span>
                                        </div>
                                        <button
                                            type="button"
                                            className={`keybind-btn ${recordingKey === 'toggleSpeaker' ? 'recording' : ''}`}
                                            onClick={() => setRecordingKey('toggleSpeaker')}
                                        >
                                            {recordingKey === 'toggleSpeaker'
                                                ? 'Tuşa basın...'
                                                : keybinds.toggleSpeakerLabel || formatKeyCode(keybinds.toggleSpeaker)}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === 'about' && (
                            <div className="settings-card settings-about-card">
                                <div className="about-brand">
                                    <img src={logo} alt="DemirkıranCAFE" className="about-logo" />
                                    <div>
                                        <div className="about-title-row">
                                            <h4>Demirkıran<span>CAFE</span></h4>
                                            <span className="about-version-pill">v{appVersion}</span>
                                        </div>
                                        <p className="about-arch">WebRTC Mediasoup SFU • Electron Desktop</p>
                                    </div>
                                </div>

                                <div className="about-divider" />

                                <button
                                    type="button"
                                    className="about-link-btn"
                                    onClick={() => window.electronAPI
                                        ? window.electronAPI.openExternal('https://cagridemirkiran.com')
                                        : window.open('https://cagridemirkiran.com', '_blank')}
                                >
                                    <span>Developed by Çağrı Demirkıran</span>
                                    <ExternalLinkIcon size={14} />
                                </button>
                            </div>
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
};

