import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import {
    isPokerSfxMuted,
    playCheckSfx,
    playFlipSfx,
    playTurnWarnSfx,
    playWinSfx,
    setPokerSfxMuted,
} from '../poker/pokerSfx';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import { useVoiceUtterances } from './useVoiceUtterances';
import '../shared/activities-shared.css';
import './UcIkiBirActivity.css';

type UcIkiBirPhase =
    | 'lobby'
    | 'countdown'
    | 'speak_teams'
    | 'guessing'
    | 'voting'
    | 'round_paused'
    | 'match_over';

interface ClubInfo {
    qid: string;
    name: string;
    shortName: string;
    country: string;
    colors: [string, string];
}

interface FeedEntry {
    id: string;
    userId: string;
    displayName: string;
    text: string;
    kind: 'team' | 'guess_ok' | 'guess_bad' | 'system';
    detail?: string;
    at: number;
}

interface UcIkiBirSeat {
    seatIndex: 0 | 1;
    userId: string;
    displayName: string;
    score: number;
    disconnected: boolean;
    spokenClub: ClubInfo | null;
    clubSpokenAtOffsetMs: number | null;
    lastRejectedGuess: string | null;
    isTranscribing: boolean;
}

interface UcIkiBirSnapshot {
    roomId: string;
    phase: UcIkiBirPhase;
    hostUserId: string | null;
    targetScore: 3 | 5 | 7;
    guessSeconds: number;
    groqConfigured: boolean;
    phaseDeadline: number | null;
    roundNumber: number;
    seats: [UcIkiBirSeat | null, UcIkiBirSeat | null];
    commonCount: number | null;
    usedPlayers: string[];
    feed: FeedEntry[];
    banner: {
        kind: 'point' | 'fault' | 'no_common' | 'timeout' | 'vote_rejected';
        title: string;
        subtitle?: string;
        sampleAnswers?: string[];
    } | null;
    vote: {
        proposedByUserId: string;
        proposedByName: string;
        playerName: string;
        club0Name: string;
        club1Name: string;
        approvals: number;
        rejections: number;
        myVote: 'approve' | 'reject' | null;
    } | null;
    winnerUserId: string | null;
}

interface UcIkiBirActivityProps {
    socket: Socket | null;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap?: Record<string, boolean>;
    onBackToHub: () => void;
    onExit: () => void;
}

export function UcIkiBirActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap = {},
    onBackToHub,
    onExit,
}: UcIkiBirActivityProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);

    const [snap, setSnap] = useState<UcIkiBirSnapshot | null>(null);
    const [muted, setMuted] = useState<boolean>(() => isPokerSfxMuted());
    const [error, setError] = useState<string | null>(null);
    const [nowMs, setNowMs] = useState<number>(Date.now());
    const [textInput, setTextInput] = useState('');
    const [apiKeyInput, setApiKeyInput] = useState('');

    const lastPhaseRef = useRef<UcIkiBirPhase>('lobby');
    const lastCountNumRef = useRef<number>(-1);

    useEffect(() => {
        if (!socket) return;
        const onState = (next: UcIkiBirSnapshot) => setSnap(next);
        socket.on('ucikibir:state', onState);
        socket.emit('ucikibir:join', { roomId, userId, displayName }, (res?: { ok?: boolean; snapshot?: UcIkiBirSnapshot }) => {
            if (res?.snapshot) setSnap(res.snapshot);
        });
        return () => {
            socket.off('ucikibir:state', onState);
            socket.emit('ucikibir:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    useEffect(() => {
        const id = setInterval(() => setNowMs(Date.now()), 120);
        return () => clearInterval(id);
    }, []);

    useEffect(() => {
        if (!error) return;
        const id = setTimeout(() => setError(null), 3200);
        return () => clearTimeout(id);
    }, [error]);

    const emitAck = useCallback((event: string, payload?: any, onOk?: () => void) => {
        if (!socket) return;
        const cb = (res?: { ok?: boolean; error?: string }) => {
            if (res && res.ok === false && res.error) {
                setError(res.error);
            } else if (res?.ok) {
                onOk?.();
            }
        };
        if (payload === undefined) socket.emit(event, cb);
        else socket.emit(event, payload, cb);
    }, [socket]);

    const mySeat = snap?.seats.find((s) => s?.userId === userId) || null;
    const isHost = Boolean(snap?.hostUserId && snap.hostUserId === userId);
    const bothSeated = Boolean(snap?.seats[0] && snap?.seats[1]);
    const remainingMs = snap?.phaseDeadline ? Math.max(0, snap.phaseDeadline - nowMs) : 0;
    const remainingSec = Math.ceil(remainingMs / 1000);
    const countdownNum = snap?.phase === 'countdown' ? Math.max(1, Math.min(3, Math.ceil(remainingMs / 1000))) : 0;

    // Ses efektleri (3-2-1 sayacı ve puan sesi)
    useEffect(() => {
        if (!snap) return;
        if (snap.phase === 'countdown' && countdownNum !== lastCountNumRef.current && countdownNum > 0) {
            lastCountNumRef.current = countdownNum;
            playTurnWarnSfx();
        }
        if (snap.phase === 'speak_teams' && lastPhaseRef.current === 'countdown') {
            playFlipSfx();
            lastCountNumRef.current = -1;
        }
        if (
            (snap.phase === 'round_paused' || snap.phase === 'match_over') &&
            lastPhaseRef.current !== snap.phase
        ) {
            if (snap.banner?.kind === 'point') playWinSfx();
            else playCheckSfx();
        }
        lastPhaseRef.current = snap.phase;
    }, [snap, countdownNum]);

    // Ses yakalama (yalnızca oturan oyuncular ve aktif turlarda)
    const micOpen = Boolean(
        mySeat &&
        snap?.groqConfigured &&
        (snap.phase === 'countdown' || snap.phase === 'speak_teams' || snap.phase === 'guessing'),
    );
    const listenActive = Boolean(
        mySeat &&
        snap?.groqConfigured &&
        (snap.phase === 'speak_teams' || snap.phase === 'guessing'),
    );

    const handleUtterance = useCallback(
        ({ audioBase64, durationMs }: { audioBase64: string; durationMs: number }) => {
            if (!socket) return;
            socket.emit('ucikibir:voice', { audioBase64, durationMs }, (res?: { ok?: boolean; error?: string }) => {
                if (res && res.ok === false && res.error) {
                    setError(res.error);
                }
            });
        },
        [socket],
    );

    const { micLevel, isCapturing, micError } = useVoiceUtterances({
        micOpen,
        listenActive,
        onUtterance: handleUtterance,
    });

    const handleSendText = () => {
        const clean = textInput.trim();
        if (!clean) return;
        emitAck('ucikibir:text-input', { text: clean }, () => setTextInput(''));
    };

    const handleSaveKey = () => {
        emitAck('ucikibir:set-api-key', { apiKey: apiKeyInput.trim() }, () => {
            setApiKeyInput('');
            playCheckSfx();
        });
    };

    const renderSeatCard = (idx: 0 | 1) => {
        const seat = snap?.seats[idx] || null;
        if (!seat) {
            return (
                <div className={`ukb-seat empty side-${idx}`}>
                    <div className="ukb-seat-empty-title">Oyuncu {idx + 1}</div>
                    {!mySeat && (
                        <button
                            type="button"
                            className="ukb-sit-btn"
                            onClick={() => emitAck('ucikibir:sit', { seatIndex: idx })}
                        >
                            + Masaya Otur
                        </button>
                    )}
                </div>
            );
        }

        const isMe = seat.userId === userId;
        const isSpeaking = Boolean(speakingMap[seat.userId] || speakingMap[seat.displayName] || (isMe && isCapturing));
        const isSeatHost = seat.userId === snap?.hostUserId;

        return (
            <div className={`ukb-seat occupied side-${idx} ${isMe ? 'me' : ''} ${seat.disconnected ? 'offline' : ''}`}>
                <div className="ukb-seat-head">
                    <span className={`ukb-avatar ${isSpeaking ? 'speaking' : ''}`}>
                        {(seat.displayName || 'O').slice(0, 1).toUpperCase()}
                    </span>
                    <div className="ukb-seat-meta">
                        <span className="ukb-seat-name">
                            {isSeatHost && '👑 '}
                            {seat.displayName}
                        </span>
                        <span className="ukb-seat-sub">
                            {seat.isTranscribing
                                ? '⏳ Algılanıyor...'
                                : isMe && listenActive
                                    ? isCapturing
                                        ? '🎙️ Kaydediliyor...'
                                        : '🎙️ Dinleniyor'
                                    : isMe
                                        ? 'Sen'
                                        : 'Rakip'}
                        </span>
                    </div>
                    {isMe && (snap?.phase === 'lobby' || snap?.phase === 'round_paused' || snap?.phase === 'match_over') && (
                        <button type="button" className="ukb-stand-btn" onClick={() => emitAck('ucikibir:stand')}>
                            Kalk
                        </button>
                    )}
                </div>

                {seat.spokenClub ? (
                    <div
                        className="ukb-club-badge"
                        style={{
                            background: `linear-gradient(135deg, ${seat.spokenClub.colors[0]}, ${seat.spokenClub.colors[1]})`,
                        }}
                    >
                        <span className="ukb-club-code">{seat.spokenClub.shortName}</span>
                        <span className="ukb-club-name">{seat.spokenClub.name}</span>
                    </div>
                ) : (
                    <div className="ukb-club-placeholder">
                        {snap?.phase === 'speak_teams' ? '🎙️ Takım söyle!' : '—'}
                    </div>
                )}

                {isMe && listenActive && (
                    <div className="ukb-mic-meter">
                        <div
                            className={`ukb-mic-fill ${isCapturing ? 'hot' : ''}`}
                            style={{ width: `${Math.round(micLevel * 100)}%` }}
                        />
                    </div>
                )}

                {isMe && seat.lastRejectedGuess && (snap?.phase === 'guessing' || snap?.phase === 'round_paused') && (
                    <button
                        type="button"
                        className="ukb-object-btn"
                        onClick={() => emitAck('ucikibir:object')}
                    >
                        🙋 İtiraz Et: &quot;{seat.lastRejectedGuess}&quot;
                    </button>
                )}
            </div>
        );
    };

    const phaseLabel =
        !snap ? 'Bağlanıyor...'
            : snap.phase === 'lobby' ? 'Lobi'
                : snap.phase === 'countdown' ? `Geri Sayım: ${countdownNum}`
                    : snap.phase === 'speak_teams' ? 'Takım Söyle!'
                        : snap.phase === 'guessing' ? `Tahmin · ${remainingSec}s`
                            : snap.phase === 'voting' ? 'İtiraz Oylaması'
                                : snap.phase === 'match_over' ? 'Maç Bitti'
                                    : 'Tur Beklemede';

    return (
        <div ref={rootRef} className="ukb-root">
            {/* Üst Bar */}
            <header className="ukb-topbar">
                <div className="ukb-top-left">
                    <button type="button" className="ukb-btn-ghost" onClick={onBackToHub}>
                        ← Oyunlar
                    </button>
                    <div className="ukb-title-wrap">
                        <span>⚽</span>
                        <strong>3 - 2 - 1 Futbol</strong>
                        <span className="ukb-mode-pill">Sesli</span>
                    </div>
                    <span className={`ukb-phase-pill phase-${snap?.phase ?? 'lobby'}`}>
                        {phaseLabel}
                    </span>
                </div>

                <div className="ukb-top-right">
                    {isHost && snap && snap.phase !== 'lobby' && (
                        <button
                            type="button"
                            className="ukb-btn-ghost"
                            onClick={() => emitAck('ucikibir:reset-match')}
                        >
                            Sıfırla
                        </button>
                    )}
                    <button
                        type="button"
                        className="ukb-btn-icon"
                        onClick={() => {
                            const n = !muted;
                            setMuted(n);
                            setPokerSfxMuted(n);
                        }}
                    >
                        {muted ? '🔇' : '🔊'}
                    </button>
                    <button
                        type="button"
                        className="act-fs-btn"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran'}
                    >
                        {isFullscreen ? '🗗' : '⛶'}
                    </button>
                    <button type="button" className="ukb-btn-exit" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {(error || micError) && (
                <div className="ukb-toast">⚠️ {error || micError}</div>
            )}

            {/* Skor Tablosu & Düello Alanı */}
            <div className="ukb-arena">
                {renderSeatCard(0)}

                <div className="ukb-scoreboard">
                    <div className="ukb-score-nums">
                        <span className="ukb-score-val">{snap?.seats[0]?.score ?? 0}</span>
                        <span className="ukb-score-sep">:</span>
                        <span className="ukb-score-val">{snap?.seats[1]?.score ?? 0}</span>
                    </div>
                    <div className="ukb-score-meta">
                        Hedef {snap?.targetScore ?? 5} · Tur {snap?.roundNumber ?? 0}
                    </div>
                </div>

                {renderSeatCard(1)}
            </div>

            {/* Orta Saha Dinamik Ekran */}
            <div className="ukb-pitch">
                {/* LOBİ */}
                {snap?.phase === 'lobby' && (
                    <div className="ukb-center-card">
                        <h2>3 - 2 - 1 Aynı Anda Takım Söyle!</h2>
                        <p className="ukb-desc">
                            Oyun sahibi sayacı başlatır. <strong>3 - 2 - 1</strong> bitince iki oyuncu aynı anda
                            mikrofona bir futbol takımı söyler; ardından iki takımda da oynamış futbolcuyu ilk
                            söyleyen <strong>+1 puan</strong> alır.
                        </p>

                        <div className="ukb-settings-row">
                            <span className="ukb-set-label">Hedef Puan:</span>
                            {([3, 5, 7] as const).map((pts) => (
                                <button
                                    key={pts}
                                    type="button"
                                    disabled={!isHost}
                                    className={`ukb-opt-btn ${snap.targetScore === pts ? 'active' : ''}`}
                                    onClick={() => emitAck('ucikibir:settings', { targetScore: pts })}
                                >
                                    {pts}
                                </button>
                            ))}
                        </div>

                        {!snap.groqConfigured && (
                            <div className="ukb-groq-box">
                                <div className="ukb-groq-title">
                                    🎙️ Ses Tanıma (Groq Whisper) Anahtarı Eksik
                                </div>
                                {isHost ? (
                                    <div className="ukb-groq-row">
                                        <input
                                            type="password"
                                            value={apiKeyInput}
                                            placeholder="gsk_... (console.groq.com ücretsiz)"
                                            onChange={(e) => setApiKeyInput(e.target.value)}
                                        />
                                        <button type="button" className="ukb-btn-sm" onClick={handleSaveKey}>
                                            Kaydet
                                        </button>
                                    </div>
                                ) : (
                                    <div className="ukb-groq-sub">
                                        Oyun sahibi anahtarı girebilir veya alttaki yazma kutusuyla oynanabilir.
                                    </div>
                                )}
                            </div>
                        )}

                        {isHost ? (
                            <button
                                type="button"
                                className="ukb-start-btn"
                                disabled={!bothSeated}
                                onClick={() => emitAck('ucikibir:start-countdown')}
                            >
                                🎬 3 - 2 - 1 Sayacını Başlat
                            </button>
                        ) : (
                            <div className="ukb-wait-note">
                                {bothSeated
                                    ? 'Oyun sahibinin 3-2-1 sayacını başlatması bekleniyor...'
                                    : 'Başlamak için iki oyuncunun masaya oturması bekleniyor...'}
                            </div>
                        )}
                    </div>
                )}

                {/* 3 - 2 - 1 GERİ SAYIM */}
                {snap?.phase === 'countdown' && (
                    <div className="ukb-countdown-stage">
                        <div key={countdownNum} className="ukb-countdown-num">
                            {countdownNum}
                        </div>
                        <div className="ukb-countdown-sub">Hazır olun — bitince aynı anda takım söyleyin!</div>
                    </div>
                )}

                {/* TAKIM SÖYLEME */}
                {snap?.phase === 'speak_teams' && (
                    <div className="ukb-go-stage">
                        <div className="ukb-go-title">🎙️ AYNI ANDA TAKIM SÖYLE!</div>
                        <div className="ukb-go-sub">
                            Kalan pencere: {remainingSec}s
                        </div>
                    </div>
                )}

                {/* FUTBOLCU TAHMİN */}
                {snap?.phase === 'guessing' && (
                    <div className="ukb-guess-stage">
                        <div className="ukb-vs-row">
                            <span className="ukb-vs-club">{snap.seats[0]?.spokenClub?.name}</span>
                            <span className="ukb-vs-sep">⚔️</span>
                            <span className="ukb-vs-club">{snap.seats[1]?.spokenClub?.name}</span>
                        </div>
                        <div className="ukb-guess-timer-row">
                            <span className={`ukb-timer-pill ${remainingSec <= 5 ? 'urgent' : ''}`}>
                                ⏱ {remainingSec}s
                            </span>
                            <span className="ukb-pool-pill">
                                {snap.commonCount === null
                                    ? '🔍 Wikidata sorgulanıyor...'
                                    : `✅ Ortak havuz hazır (${snap.commonCount} kayıt)`}
                            </span>
                        </div>
                        <div className="ukb-feed-list">
                            {snap.feed.slice(-5).map((entry) => (
                                <div key={entry.id} className={`ukb-feed-item kind-${entry.kind}`}>
                                    <strong>{entry.displayName}:</strong> {entry.text}
                                    {entry.detail && <span className="ukb-feed-detail"> · {entry.detail}</span>}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* İTİRAZ OYLAMASI */}
                {snap?.phase === 'voting' && snap.vote && (
                    <div className="ukb-center-card vote">
                        <h3>🙋 İtiraz Oylaması</h3>
                        <p className="ukb-desc">
                            <strong>{snap.vote.proposedByName}</strong> soruyor:
                            <br />
                            <span className="ukb-vote-word">&quot;{snap.vote.playerName}&quot;</span> hem{' '}
                            <strong>{snap.vote.club0Name}</strong> hem <strong>{snap.vote.club1Name}</strong> forması
                            giydi mi?
                        </p>
                        <div className="ukb-vote-btns">
                            <button
                                type="button"
                                className={`ukb-vote-btn yes ${snap.vote.myVote === 'approve' ? 'selected' : ''}`}
                                onClick={() => emitAck('ucikibir:vote', { approve: true })}
                            >
                                👍 Evet Oynadı ({snap.vote.approvals})
                            </button>
                            <button
                                type="button"
                                className={`ukb-vote-btn no ${snap.vote.myVote === 'reject' ? 'selected' : ''}`}
                                onClick={() => emitAck('ucikibir:vote', { approve: false })}
                            >
                                👎 Hayır ({snap.vote.rejections})
                            </button>
                        </div>
                        {isHost && (
                            <button
                                type="button"
                                className="ukb-btn-sm"
                                onClick={() => emitAck('ucikibir:finalize-vote')}
                            >
                                Oylamayı Şimdi Bitir
                            </button>
                        )}
                    </div>
                )}

                {/* TUR ARASI / UYARI / BEKLEME (Host tekrar başlatır) */}
                {snap?.phase === 'round_paused' && (
                    <div className={`ukb-center-card banner-${snap.banner?.kind ?? 'fault'}`}>
                        <h2>{snap.banner?.title || 'Tur beklemede'}</h2>
                        {snap.banner?.subtitle && <p className="ukb-desc">{snap.banner.subtitle}</p>}
                        {snap.banner?.sampleAnswers && snap.banner.sampleAnswers.length > 0 && (
                            <div className="ukb-samples">
                                <span>Örnek ortak futbolcular:</span>
                                <div className="ukb-sample-chips">
                                    {snap.banner.sampleAnswers.map((name) => (
                                        <span key={name} className="ukb-sample-chip">{name}</span>
                                    ))}
                                </div>
                            </div>
                        )}
                        {isHost ? (
                            <button
                                type="button"
                                className="ukb-start-btn"
                                disabled={!bothSeated}
                                onClick={() => emitAck('ucikibir:start-countdown')}
                            >
                                🎬 3 - 2 - 1 Sayacını Başlat
                            </button>
                        ) : (
                            <div className="ukb-wait-note">Oyun sahibinin yeni sayacı başlatması bekleniyor...</div>
                        )}
                    </div>
                )}

                {/* MAÇ SONU */}
                {snap?.phase === 'match_over' && (
                    <div className="ukb-center-card banner-point">
                        <h2>{snap.banner?.title || 'Maç Bitti!'}</h2>
                        {snap.banner?.subtitle && <p className="ukb-desc">{snap.banner.subtitle}</p>}
                        {isHost ? (
                            <button
                                type="button"
                                className="ukb-start-btn"
                                disabled={!bothSeated}
                                onClick={() => emitAck('ucikibir:start-countdown')}
                            >
                                🔄 Yeni Maç Başlat
                            </button>
                        ) : (
                            <div className="ukb-wait-note">Oyun sahibinin yeni maç başlatması bekleniyor...</div>
                        )}
                    </div>
                )}
            </div>

            {/* Alt Hibrit Bar (Ses durumu + Yedek klavye girişi) */}
            <footer className="ukb-bottom-bar">
                <span className="ukb-bottom-hint">
                    {!mySeat
                        ? '👀 İzleyici modundasınız · İtiraz oylamalarına katılabilirsiniz'
                        : !snap?.groqConfigured
                            ? '⌨️ Groq API anahtarı girilene kadar yazarak oynayabilirsiniz'
                            : listenActive
                                ? '🎙️ Mikrofon aktif — doğrudan konuşarak söyle (altta yedek yazma kutusu da var)'
                                : '🎙️ Sayaç bitince mikrofonunuz otomatik dinlemeye geçer'}
                </span>
                {mySeat && (snap?.phase === 'speak_teams' || snap?.phase === 'guessing') && (
                    <form
                        className="ukb-text-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            handleSendText();
                        }}
                    >
                        <input
                            type="text"
                            value={textInput}
                            onChange={(e) => setTextInput(e.target.value)}
                            placeholder={
                                !mySeat.spokenClub && snap.phase === 'speak_teams'
                                    ? 'Takım yaz (yedek)...'
                                    : 'Futbolcu yaz (yedek)...'
                            }
                        />
                        <button type="submit" disabled={!textInput.trim()}>
                            Gönder
                        </button>
                    </form>
                )}
            </footer>
        </div>
    );
}
