import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { playCheckSfx, playDealSfx, playTurnWarnSfx, playWinSfx, isPokerSfxMuted, setPokerSfxMuted } from '../poker/pokerSfx';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import '../shared/activities-shared.css';
import './IsimSehirActivity.css';

type CategoryKey = 'isim' | 'sehir_ulke' | 'hayvan' | 'bitki' | 'esya' | 'unlu';

const CAT_ICON: Record<CategoryKey, string> = {
    isim: '🧑',
    sehir_ulke: '🌍',
    hayvan: '🦁',
    bitki: '🌿',
    esya: '🪑',
    unlu: '⭐',
};

const RANK_MEDAL = (rank: number | null) =>
    rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank ? `#${rank}` : '';

interface Snapshot {
    roomId: string;
    phase: 'lobby' | 'writing' | 'voting' | 'round_results' | 'match_over';
    hostUserId: string | null;
    totalRounds: number;
    roundSeconds: number;
    currentRound: number;
    currentLetter: string;
    phaseDeadline: number | null;
    fastCountdownTriggered: boolean;
    categories: Array<{ key: CategoryKey; label: string }>;
    players: Array<{ userId: string; displayName: string; totalScore: number; submitted: boolean; finishRank: number | null; disconnected: boolean }>;
    myDraft: Partial<Record<CategoryKey, string>>;
    pendingVotes: Array<{
        itemId: string;
        userId: string;
        displayName: string;
        category: CategoryKey;
        rawAnswer: string;
        approvals: number;
        rejections: number;
        myVote: 'approve' | 'reject' | null;
    }>;
    lastRoundResults: Array<{
        userId: string;
        displayName: string;
        finishRank: number | null;
        speedBonus: number;
        roundScore: number;
        totalScore: number;
        cells: Record<CategoryKey, { rawAnswer: string; status: 'empty' | 'accepted' | 'rejected'; source: 'auto' | 'vote' | 'empty'; reason?: string; points: number }>;
    }>;
}

interface IsimSehirActivityProps {
    socket: any;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap: Record<string, boolean>;
    onBackToHub?: () => void;
    onExit: () => void;
}

const TR_MAP: Record<string, string> = { i: 'İ', ı: 'I', ş: 'Ş', ğ: 'Ğ', ü: 'Ü', ö: 'Ö', ç: 'Ç' };
function trFirstUpper(val: string): string {
    const t = val.trim();
    if (!t) return '';
    return TR_MAP[t[0]] ?? t[0].toUpperCase();
}

export function IsimSehirActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap,
    onBackToHub,
    onExit,
}: IsimSehirActivityProps) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);
    const [state, setState] = useState<Snapshot | null>(null);
    const [answers, setAnswers] = useState<Partial<Record<CategoryKey, string>>>({});
    const [remainingSec, setRemainingSec] = useState(0);
    const [sfxMuted, setSfxMuted] = useState<boolean>(() => isPokerSfxMuted());
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const showErr = (m: string) => {
        setErrorMsg(m);
        setTimeout(() => setErrorMsg((c) => (c === m ? null : c)), 3000);
    };

    useEffect(() => {
        if (!socket) return;
        let lastRound = 0;
        let lastPhase = '';
        const handleState = (next: Snapshot) => {
            if (next.phase === 'writing' && next.currentRound !== lastRound) {
                setAnswers(next.myDraft || {});
                playDealSfx();
                lastRound = next.currentRound;
            } else if (next.phase !== lastPhase && (next.phase === 'round_results' || next.phase === 'match_over')) {
                playWinSfx();
            } else if (next.phase !== lastPhase && next.phase === 'voting') {
                playCheckSfx();
            }
            lastPhase = next.phase;
            setState(next);
        };
        socket.on('isimsehir:state', handleState);
        socket.emit('isimsehir:join', { roomId, userId, displayName }, (res: any) => {
            if (res?.snapshot) handleState(res.snapshot);
        });
        return () => {
            socket.off('isimsehir:state', handleState);
            socket.emit('isimsehir:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    useEffect(() => {
        const dl = state?.phaseDeadline;
        if (!dl) { setRemainingSec(0); return; }
        let warned = false;
        const tick = () => {
            const left = Math.max(0, Math.ceil((dl - Date.now()) / 1000));
            setRemainingSec(left);
            if (left === 5 && !warned && state?.phase === 'writing') {
                warned = true;
                playTurnWarnSfx();
            }
        };
        tick();
        const id = window.setInterval(tick, 200);
        return () => window.clearInterval(id);
    }, [state?.phaseDeadline, state?.phase]);

    const emitCb = (event: string, data?: any) => {
        if (!socket) return;
        socket.emit(event, data, (res: any) => {
            if (res && res.ok === false && res.error) showErr(res.error);
        });
    };

    const handleInput = (key: CategoryKey, value: string) => {
        const next = { ...answers, [key]: value };
        setAnswers(next);
        socket?.emit('isimsehir:draft', { answers: next });
    };

    const isHost = Boolean(state && (!state.hostUserId || state.hostUserId === userId));
    const myPlayer = state?.players.find((p) => p.userId === userId);
    const catLabel = (k: CategoryKey) => state?.categories.find((c) => c.key === k)?.label || k;

    return (
        <div className="ish-root" ref={rootRef}>
            <header className="ish-topbar">
                <div className="ish-top-left">
                    {onBackToHub && (
                        <button type="button" className="ish-pill-btn" onClick={onBackToHub}>
                            ← Oyunlar
                        </button>
                    )}
                    <span className="ish-badge">A-Z</span>
                    <span className="ish-title">İsim Şehir Hayvan</span>
                    {state && state.currentRound > 0 && (
                        <span className="ish-meta">
                            Tur {state.currentRound}/{state.totalRounds}
                        </span>
                    )}
                    {state?.phase === 'writing' && remainingSec > 0 && (
                        <span className={`ish-timer ${remainingSec <= 15 ? 'urgent' : ''}`}>
                            ⏱ {remainingSec}s {state.fastCountdownTriggered ? '(Hızlandırıldı!)' : ''}
                        </span>
                    )}
                    {state?.phase === 'voting' && (
                        <span className="ish-timer vote">
                            🗳 Oylama ({state.pendingVotes.filter((v) => v.myVote !== null).length}/{state.pendingVotes.length})
                        </span>
                    )}
                </div>

                <div className="ish-top-right">
                    <button
                        type="button"
                        className="ish-icon-btn"
                        onClick={() => {
                            const n = !sfxMuted;
                            setSfxMuted(n);
                            setPokerSfxMuted(n);
                        }}
                    >
                        {sfxMuted ? '🔇' : '🔊'}
                    </button>
                    <button
                        type="button"
                        className="act-fs-btn"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                    >
                        {isFullscreen ? '🗗' : '⛶'}
                    </button>
                    <button type="button" className="ish-exit-btn" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {errorMsg && <div className="ish-toast">⚠️ {errorMsg}</div>}

            {/* Oyuncu şeridi (Konuşma halkası ile) */}
            <div className="ish-players-strip">
                {state?.players.map((p) => {
                    const speaking = Boolean(speakingMap[p.userId] || speakingMap[p.displayName]);
                    return (
                        <div key={p.userId} className={`ish-player-chip ${p.submitted && state.phase === 'writing' ? 'done' : ''}`}>
                            <div className={`ish-avatar-ring ${speaking ? 'is-speaking' : ''}`}>
                                <Avatar name={p.displayName} size="sm" />
                            </div>
                            <span className="ish-p-name">
                                {p.displayName}
                                {state.hostUserId === p.userId ? ' 👑' : ''}
                            </span>
                            <span className="ish-p-score">{p.totalScore}p</span>
                            {state.phase === 'writing' && (
                                <span className="ish-p-state">
                                    {p.submitted ? `${RANK_MEDAL(p.finishRank)} ✅` : '✏️'}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>

            <main className="ish-body">
                {/* LOBİ */}
                {state?.phase === 'lobby' && (
                    <div className="ish-center-card">
                        <h2>Türkçe İsim Şehir Hayvan</h2>
                        <p className="ish-desc">
                            <strong>isimsehir.tr</strong> tarzı 6 kategori (<em>İsim, Ülke/Şehir, Hayvan, Bitki, Eşya, Ünlü</em>).
                            İlk bitirenler hız bonusu kazanır (<strong>🥇 +15 · 🥈 +10 · 🥉 +5</strong>, en az 3 doğru).
                            Sözlükte olmayan kelimeler oylamaya açılır; herkes oy kullanınca sonuçlanır.
                        </p>

                        <div className="ish-settings-row">
                            <div className="ish-setting-block">
                                <span>Tur Sayısı</span>
                                <div className="ish-opts">
                                    {[3, 5, 7].map((n) => (
                                        <button
                                            key={n}
                                            type="button"
                                            disabled={!isHost}
                                            className={`ish-opt ${state.totalRounds === n ? 'active' : ''}`}
                                            onClick={() => emitCb('isimsehir:settings', { totalRounds: n })}
                                        >
                                            {n} Tur
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="ish-setting-block">
                                <span>Tur Süresi</span>
                                <div className="ish-opts">
                                    {[45, 60, 90].map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            disabled={!isHost}
                                            className={`ish-opt ${state.roundSeconds === s ? 'active' : ''}`}
                                            onClick={() => emitCb('isimsehir:settings', { roundSeconds: s })}
                                        >
                                            {s} sn
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {isHost ? (
                            <button type="button" className="ish-btn primary" onClick={() => emitCb('isimsehir:start')}>
                                👑 Oyunu Başlat
                            </button>
                        ) : (
                            <div className="ish-wait-note">Oda sahibinin oyunu başlatması bekleniyor...</div>
                        )}
                    </div>
                )}

                {/* YAZMA AŞAMASI */}
                {state?.phase === 'writing' && (
                    <div className="ish-writing-wrap">
                        <div className="ish-letter-box">
                            <span className="ish-letter-label">HARF</span>
                            <span className="ish-letter">{state.currentLetter}</span>
                        </div>

                        <div className="ish-form-grid">
                            {state.categories.map((cat) => {
                                const val = answers[cat.key] || '';
                                const first = trFirstUpper(val);
                                const isValidStart = first === state.currentLetter;
                                const isWrongStart = val.trim().length > 0 && !isValidStart;
                                return (
                                    <label
                                        key={cat.key}
                                        className={`ish-field ${isValidStart ? 'ok' : isWrongStart ? 'bad' : ''}`}
                                    >
                                        <span className="ish-field-label">
                                            {CAT_ICON[cat.key]} {cat.label}
                                            {isWrongStart && <small> ({state.currentLetter} ile başlamalı!)</small>}
                                        </span>
                                        <input
                                            type="text"
                                            value={val}
                                            disabled={Boolean(myPlayer?.submitted)}
                                            placeholder={`${state.currentLetter} ile başlayan ${cat.label.toLowerCase()}...`}
                                            onChange={(e) => handleInput(cat.key, e.target.value)}
                                        />
                                    </label>
                                );
                            })}
                        </div>

                        <div className="ish-submit-row">
                            {myPlayer?.submitted ? (
                                <div className="ish-submitted-badge">✅ Cevapların gönderildi, diğer oyuncular bekleniyor...</div>
                            ) : (
                                <button
                                    type="button"
                                    className="ish-btn primary"
                                    onClick={() => emitCb('isimsehir:submit', { answers })}
                                >
                                    Bitirdim! (Süreyi 15s&apos;ye İndir)
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* MANUEL OYLAMA AŞAMASI */}
                {state?.phase === 'voting' && (
                    <div className="ish-voting-wrap">
                        <div className="ish-voting-header">
                            <h3>Belirsiz Kelime Oylaması ({state.pendingVotes.length} Kelime)</h3>
                            <span>Sözlükte bulunamayan kelimeleri oylayın · Herkes oy verdiğinde otomatik biter (Eşitlikte kabul edilir)</span>
                        </div>
                        <div className="ish-vote-list">
                            {state.pendingVotes.map((item) => (
                                <div key={item.itemId} className="ish-vote-card">
                                    <div className="ish-vote-info">
                                        <span className="ish-vote-cat">{catLabel(item.category)}</span>
                                        <strong className="ish-vote-word">{item.rawAnswer}</strong>
                                        <span className="ish-vote-by">Yazan: {item.displayName}</span>
                                    </div>
                                    <div className="ish-vote-actions">
                                        <button
                                            type="button"
                                            className={`ish-vote-btn yes ${item.myVote === 'approve' ? 'selected' : ''}`}
                                            onClick={() => emitCb('isimsehir:vote', { itemId: item.itemId, approve: true })}
                                        >
                                            👍 Kabul ({item.approvals})
                                        </button>
                                        <button
                                            type="button"
                                            className={`ish-vote-btn no ${item.myVote === 'reject' ? 'selected' : ''}`}
                                            onClick={() => emitCb('isimsehir:vote', { itemId: item.itemId, approve: false })}
                                        >
                                            👎 Red ({item.rejections})
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        {isHost && (
                            <button type="button" className="ish-btn primary" onClick={() => emitCb('isimsehir:next')}>
                                Oylamayı Tamamla
                            </button>
                        )}
                    </div>
                )}

                {/* TUR SONUÇLARI / OYUN SONU */}
                {(state?.phase === 'round_results' || state?.phase === 'match_over') && (
                    <div className="ish-results-wrap">
                        <div className="ish-results-head">
                            <h3>
                                {state.phase === 'match_over'
                                    ? '🏆 Oyun Bitti! Final Sıralaması'
                                    : `Tur ${state.currentRound} Sonuçları (Harf: ${state.currentLetter})`}
                            </h3>
                            {isHost && state.phase === 'round_results' && (
                                <button type="button" className="ish-btn primary sm" onClick={() => emitCb('isimsehir:next')}>
                                    Sonraki Tur →
                                </button>
                            )}
                            {isHost && state.phase === 'match_over' && (
                                <button type="button" className="ish-btn primary sm" onClick={() => emitCb('isimsehir:start')}>
                                    🔄 Yeni Oyun
                                </button>
                            )}
                        </div>

                        <div className="ish-table-scroll">
                            <table className="ish-table">
                                <thead>
                                    <tr>
                                        <th>Oyuncu</th>
                                        {state.categories.map((c) => (
                                            <th key={c.key}>{CAT_ICON[c.key]} {c.label}</th>
                                        ))}
                                        <th>Hız</th>
                                        <th>Tur</th>
                                        <th>Toplam</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {state.lastRoundResults.map((row) => (
                                        <tr key={row.userId}>
                                            <td className="ish-td-name">
                                                {RANK_MEDAL(row.finishRank)} {row.displayName}
                                            </td>
                                            {state.categories.map((c) => {
                                                const cell = row.cells[c.key];
                                                return (
                                                    <td key={c.key} className={`ish-cell ${cell.status}`}>
                                                        <div className="ish-cell-word">{cell.rawAnswer || '—'}</div>
                                                        <div className="ish-cell-pts">
                                                            {cell.points > 0 ? `+${cell.points}` : '0'}
                                                            {cell.source === 'vote' ? ' (oy)' : ''}
                                                        </div>
                                                    </td>
                                                );
                                            })}
                                            <td className="ish-td-speed">
                                                {row.speedBonus > 0 ? `+${row.speedBonus}` : '—'}
                                            </td>
                                            <td className="ish-td-round">+{row.roundScore}</td>
                                            <td className="ish-td-total">{row.totalScore}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}
