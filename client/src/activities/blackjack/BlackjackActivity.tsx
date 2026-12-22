import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { PlayingCard } from '../poker/PlayingCard';
import { isPokerSfxMuted, playCheckSfx, playChipSfx, playDealSfx, playWinSfx, setPokerSfxMuted } from '../poker/pokerSfx';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import { useStageScale } from '../shared/useStageScale';
import '../shared/activities-shared.css';
import './BlackjackActivity.css';

interface BlackjackHandState {
    cards: string[];
    bet: number;
    value: number;
    isSoft: boolean;
    isBlackjack: boolean;
    isSplit: boolean;
    doubled: boolean;
    stood: boolean;
    busted: boolean;
    outcome: 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | null;
    payoutDelta: number;
}

interface BlackjackSideBetResult {
    kind: 'perfectPairs' | 'twentyOnePlusThree';
    amount: number;
    label: string | null;
    multiplier: number;
    payout: number;
}

interface BlackjackSeatState {
    seatIndex: number;
    userId: string;
    displayName: string;
    isBot: boolean;
    chips: number;
    pendingBet: number;
    pendingSideBets?: { perfectPairs: number; twentyOnePlusThree: number };
    sideBetResults?: BlackjackSideBetResult[];
    betLocked: boolean;
    disconnected: boolean;
    hands: BlackjackHandState[];
}

interface BlackjackSnapshot {
    publicState: {
        roomId: string;
        roundNumber: number;
        phase: 'waiting' | 'betting' | 'playing' | 'settlement';
        hostUserId: string | null;
        minBet: number;
        maxBet: number;
        sideBetMin?: number;
        sideBetMax?: number;
        startingChips: number;
        phaseDeadline: number | null;
        dealerCards: string[];
        dealerHoleHidden: boolean;
        dealerValue: number;
        actingSeat: number | null;
        actingHandIndex: number;
        seats: (BlackjackSeatState | null)[];
        shoeRemaining: number;
    };
    mySeatIndex: number | null;
    legalActions: {
        canHit: boolean;
        canStand: boolean;
        canDouble: boolean;
        canSplit: boolean;
    } | null;
}

interface BlackjackActivityProps {
    socket: any;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap: Record<string, boolean>;
    onBackToHub?: () => void;
    onExit: () => void;
}

const OUTCOME_LABEL: Record<string, string> = {
    blackjack: 'BLACKJACK! 3:2',
    win: 'KAZANDI',
    push: 'BERABERE',
    lose: 'KAYBETTİ',
    bust: 'PATLADI (BUST)',
};

const CHIP_VALUES = [50, 100, 250, 500, 1000];
const SIDE_BET_OPTIONS = [0, 50, 100, 250, 500];

export function BlackjackActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap,
    onBackToHub,
    onExit,
}: BlackjackActivityProps) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLElement | null>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);
    const tableScale = useStageScale(stageRef, 960, 440, 12, 0.44, 1.18);
    const [snapshot, setSnapshot] = useState<BlackjackSnapshot | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [draftBet, setDraftBet] = useState<number>(100);
    const [draftPP, setDraftPP] = useState<number>(0);
    const [draft21, setDraft21] = useState<number>(0);
    const lastSideBetSfxRoundRef = useRef<number>(-1);
    const [remainingSec, setRemainingSec] = useState<number>(0);
    const [sfxMuted, setSfxMuted] = useState<boolean>(() => isPokerSfxMuted());

    const showErr = (msg: string) => {
        setErrorMsg(msg);
        setTimeout(() => setErrorMsg((c) => (c === msg ? null : c)), 3000);
    };

    useEffect(() => {
        if (!socket) return;
        let lastPhase = '';
        const handleState = (next: BlackjackSnapshot) => {
            const phase = next.publicState.phase;
            if (phase !== lastPhase) {
                if (phase === 'betting') {
                    setDraftPP(0);
                    setDraft21(0);
                }
                if (phase === 'playing') {
                    playDealSfx();
                    const seat = next.mySeatIndex !== null ? next.publicState.seats[next.mySeatIndex] : null;
                    if (
                        seat?.sideBetResults?.some((r) => r.payout > 0) &&
                        lastSideBetSfxRoundRef.current !== next.publicState.roundNumber
                    ) {
                        lastSideBetSfxRoundRef.current = next.publicState.roundNumber;
                        playWinSfx();
                    }
                }
                if (phase === 'settlement') playWinSfx();
                lastPhase = phase;
            }
            setSnapshot(next);
        };
        socket.on('blackjack:state', handleState);
        socket.emit('blackjack:join', { roomId, userId, displayName }, (res: any) => {
            if (res?.snapshot) handleState(res.snapshot);
        });
        return () => {
            socket.off('blackjack:state', handleState);
            socket.emit('blackjack:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    useEffect(() => {
        const deadline = snapshot?.publicState.phaseDeadline;
        if (!deadline) {
            setRemainingSec(0);
            return;
        }
        const update = () => setRemainingSec(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
        update();
        const id = window.setInterval(update, 200);
        return () => window.clearInterval(id);
    }, [snapshot?.publicState.phaseDeadline]);

    const emitCb = (event: string, data?: any) => {
        if (!socket) return;
        socket.emit(event, data, (res: any) => {
            if (res && res.ok === false && res.error) showErr(res.error);
        });
    };

    const toggleSfx = () => {
        const next = !sfxMuted;
        setSfxMuted(next);
        setPokerSfxMuted(next);
    };

    const pub = snapshot?.publicState;
    const mySeatIdx = snapshot?.mySeatIndex ?? null;
    const mySeat = mySeatIdx !== null && pub ? pub.seats[mySeatIdx] : null;
    const isHost = Boolean(pub && (!pub.hostUserId || pub.hostUserId === userId));
    const seatedCount = pub ? pub.seats.filter(Boolean).length : 0;
    const botCount = pub ? pub.seats.filter((s) => s?.isBot).length : 0;

    return (
        <div className="bj-root" ref={rootRef}>
            <header className="bj-topbar">
                <div className="bj-topbar-left">
                    {onBackToHub && (
                        <button type="button" className="bj-pill-btn" onClick={onBackToHub}>
                            ← Oyunlar
                        </button>
                    )}
                    <span className="bj-badge">21</span>
                    <span className="bj-title">Blackjack</span>
                    {pub && (
                        <span className="bj-meta">
                            Tur #{pub.roundNumber} · Deste: {pub.shoeRemaining}
                        </span>
                    )}
                    {remainingSec > 0 && (
                        <span className={`bj-timer-pill ${remainingSec <= 5 ? 'urgent' : ''}`}>
                            ⏱ {remainingSec}s
                        </span>
                    )}
                </div>

                <div className="bj-topbar-right">
                    {isHost && (
                        <>
                            <button
                                type="button"
                                className="bj-pill-btn"
                                disabled={seatedCount >= 7}
                                onClick={() => emitCb('blackjack:add-bot')}
                            >
                                + Bot
                            </button>
                            {botCount > 0 && (
                                <button
                                    type="button"
                                    className="bj-pill-btn"
                                    onClick={() => emitCb('blackjack:remove-bot')}
                                >
                                    − Bot
                                </button>
                            )}
                        </>
                    )}
                    <button type="button" className="bj-icon-btn" onClick={toggleSfx}>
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
                    <button type="button" className="bj-exit-btn" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {errorMsg && <div className="bj-toast">⚠️ {errorMsg}</div>}

            <main className="bj-table-area" ref={stageRef}>
                <div
                    className="bj-felt"
                    style={{
                        width: 940,
                        height: 430,
                        maxWidth: 'none',
                        flexShrink: 0,
                        transform: `scale(${tableScale})`,
                        transformOrigin: 'center center',
                    }}
                >
                    <div className="bj-felt-arc-label">BLACKJACK ÖDEME 3:2 · KASA 17&apos;DE KALIR</div>

                    {/* Kasa (Dealer) Alanı */}
                    <div className="bj-dealer-zone">
                        <div className="bj-dealer-header">
                            <span className="bj-dealer-label">KASA (DEALER)</span>
                            {pub && pub.dealerCards.length > 0 && (
                                <span className={`bj-value-pill ${pub.dealerValue > 21 ? 'bust' : ''}`}>
                                    {pub.dealerHoleHidden ? `${pub.dealerValue}+` : pub.dealerValue}
                                </span>
                            )}
                        </div>
                        <div className="bj-cards-row">
                            {pub?.dealerCards.map((c, idx) => (
                                <PlayingCard
                                    key={`d-${pub.roundNumber}-${idx}-${c}`}
                                    card={c === 'BACK' ? null : c}
                                    faceDown={c === 'BACK'}
                                    size="lg"
                                    dealDelayMs={idx * 70}
                                />
                            ))}
                            {pub?.phase === 'waiting' && (
                                <div className="bj-wait-center">
                                    {seatedCount === 0 ? (
                                        <span>Oynamak için aşağıdan bir koltuğa oturun</span>
                                    ) : isHost ? (
                                        <button
                                            type="button"
                                            className="bj-btn primary"
                                            onClick={() => emitCb('blackjack:start')}
                                        >
                                            👑 Oyunu Başlat
                                        </button>
                                    ) : (
                                        <span>Oda sahibinin oyunu başlatması bekleniyor...</span>
                                    )}
                                </div>
                            )}
                            {pub?.phase === 'betting' && (
                                <div className="bj-wait-center">
                                    <span>Bahislerinizi koyun ({remainingSec}s)</span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* 7 Oyuncu Koltuğu */}
                    <div className="bj-seats-row">
                        {pub?.seats.map((seat, idx) => {
                            if (!seat) {
                                return (
                                    <div key={idx} className="bj-seat empty">
                                        {mySeatIdx === null && (
                                            <button
                                                type="button"
                                                className="bj-sit-btn"
                                                onClick={() => emitCb('blackjack:sit', { seatIndex: idx })}
                                            >
                                                + Otur
                                            </button>
                                        )}
                                    </div>
                                );
                            }
                            const isMe = idx === mySeatIdx;
                            const isSpeaking = Boolean(speakingMap[seat.userId] || speakingMap[seat.displayName]);
                            const isActingSeat = pub.actingSeat === idx;

                            return (
                                <div
                                    key={idx}
                                    className={`bj-seat occupied ${isMe ? 'is-me' : ''} ${isActingSeat ? 'is-acting' : ''}`}
                                >
                                    <div className="bj-seat-hands">
                                        {seat.sideBetResults && seat.sideBetResults.length > 0 && (
                                            <div className="bj-side-results-row">
                                                {seat.sideBetResults.map((r) => {
                                                    const won = r.payout > 0;
                                                    const tag = r.kind === 'perfectPairs' ? 'PP' : '21+3';
                                                    return (
                                                        <span
                                                            key={r.kind}
                                                            className={`bj-side-result ${won ? 'win' : 'lose'}`}
                                                        >
                                                            {won ? `${r.label} +${r.payout - r.amount}` : `${tag} -${r.amount}`}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {seat.hands.map((hand, hIdx) => {
                                            const activeHand = isActingSeat && pub.actingHandIndex === hIdx;
                                            return (
                                                <div
                                                    key={hIdx}
                                                    className={`bj-hand-box ${activeHand ? 'active' : ''} ${hand.outcome ? `out-${hand.outcome}` : ''}`}
                                                >
                                                    <div className="bj-cards-fan">
                                                        {hand.cards.map((c, ci) => (
                                                            <PlayingCard
                                                                key={`${ci}-${c}`}
                                                                card={c}
                                                                size="sm"
                                                                dealDelayMs={ci * 60}
                                                            />
                                                        ))}
                                                    </div>
                                                    <div className="bj-hand-meta">
                                                        <span className={`bj-value-pill sm ${hand.busted ? 'bust' : ''}`}>
                                                            {hand.value}{hand.isSoft && !hand.busted ? '*' : ''}
                                                        </span>
                                                        <span className="bj-bet-tag">{hand.bet}</span>
                                                    </div>
                                                    {hand.outcome && (
                                                        <div className={`bj-outcome-pill ${hand.outcome}`}>
                                                            {OUTCOME_LABEL[hand.outcome]}
                                                            {hand.payoutDelta !== 0 && ` (${hand.payoutDelta > 0 ? '+' : ''}${hand.payoutDelta})`}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                        {seat.hands.length === 0 && pub.phase === 'betting' && (
                                            <div className={`bj-pending-bet ${seat.betLocked ? 'locked' : ''}`}>
                                                {seat.pendingBet > 0 ? `🪙 ${seat.pendingBet}` : 'Bahis bekleniyor'}
                                                {(seat.pendingSideBets?.perfectPairs || 0) > 0 && ` · PP ${seat.pendingSideBets!.perfectPairs}`}
                                                {(seat.pendingSideBets?.twentyOnePlusThree || 0) > 0 && ` · 21+3 ${seat.pendingSideBets!.twentyOnePlusThree}`}
                                                {seat.betLocked && seat.pendingBet > 0 ? ' ✓' : ''}
                                            </div>
                                        )}
                                    </div>

                                    <div className={`bj-avatar-ring ${isSpeaking ? 'is-speaking' : ''}`}>
                                        <Avatar name={seat.displayName} size="md" />
                                    </div>
                                    <div className="bj-plate">
                                        <span className="bj-name">
                                            {seat.displayName} {seat.isBot ? '🤖' : ''}
                                        </span>
                                        <span className="bj-chips">🪙 {seat.chips.toLocaleString('en-US')}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </main>

            {/* Alt Kontrol Barı */}
            <footer className="bj-action-bar">
                {!mySeat && (
                    <div className="bj-bar-info">👀 İzleyici modundasınız · Oynamak için boş bir + Otur koltuğuna tıklayın</div>
                )}

                {mySeat && mySeat.chips < (pub?.minBet || 50) && pub?.phase !== 'playing' && (
                    <button type="button" className="bj-btn primary" onClick={() => emitCb('blackjack:rebuy')}>
                        ♻️ Ücretsiz Rebuy ({(pub?.startingChips || 10000).toLocaleString('en-US')})
                    </button>
                )}

                {mySeat && pub?.phase === 'betting' && !mySeat.betLocked && mySeat.chips >= pub.minBet && (() => {
                    const mainBet = Math.min(mySeat.chips, Math.max(pub.minBet, draftBet));
                    const sideTotal = draftPP + draft21;
                    return (
                        <div className="bj-bet-controls">
                            <div className="bj-chip-btns">
                                {CHIP_VALUES.map((val) => (
                                    <button
                                        key={val}
                                        type="button"
                                        className="bj-chip-btn"
                                        onClick={() => {
                                            playChipSfx();
                                            setDraftBet((prev) => Math.min(pub.maxBet, Math.min(mySeat.chips - sideTotal, prev + val)));
                                        }}
                                    >
                                        +{val}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    className="bj-chip-btn clear"
                                    onClick={() => {
                                        setDraftBet(pub.minBet);
                                        setDraftPP(0);
                                        setDraft21(0);
                                    }}
                                >
                                    Sıfırla ({pub.minBet})
                                </button>
                            </div>
                            <div className="bj-side-bets">
                                <div className="bj-side-row" title="Karışık Çift 6:1 · Renkli Çift 12:1 · Mükemmel Çift 25:1">
                                    <span className="bj-side-label">Perfect Pairs</span>
                                    {SIDE_BET_OPTIONS.map((opt) => (
                                        <button
                                            key={opt}
                                            type="button"
                                            className={`bj-side-opt ${draftPP === opt ? 'selected' : ''}`}
                                            disabled={opt > 0 && mainBet + opt + draft21 > mySeat.chips}
                                            onClick={() => {
                                                playChipSfx();
                                                setDraftPP(opt);
                                            }}
                                        >
                                            {opt === 0 ? 'Yok' : opt}
                                        </button>
                                    ))}
                                </div>
                                <div className="bj-side-row" title="Floş 5:1 · Kent 10:1 · Üçlü 30:1 · Sıralı Floş 40:1 · Aynı Takım Üçlü 100:1">
                                    <span className="bj-side-label">21+3</span>
                                    {SIDE_BET_OPTIONS.map((opt) => (
                                        <button
                                            key={opt}
                                            type="button"
                                            className={`bj-side-opt ${draft21 === opt ? 'selected' : ''}`}
                                            disabled={opt > 0 && mainBet + draftPP + opt > mySeat.chips}
                                            onClick={() => {
                                                playChipSfx();
                                                setDraft21(opt);
                                            }}
                                        >
                                            {opt === 0 ? 'Yok' : opt}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <button
                                type="button"
                                className="bj-btn primary"
                                onClick={() => {
                                    playChipSfx();
                                    emitCb('blackjack:bet', {
                                        amount: mainBet,
                                        lock: true,
                                        sideBets: { perfectPairs: draftPP, twentyOnePlusThree: draft21 },
                                    });
                                }}
                            >
                                {sideTotal > 0 ? `Bahsi Onayla (${mainBet} + Yan ${sideTotal})` : `Bahsi Onayla (${mainBet})`}
                            </button>
                        </div>
                    );
                })()}

                {snapshot?.legalActions && (
                    <div className="bj-play-controls">
                        <button
                            type="button"
                            className="bj-btn hit"
                            onClick={() => { playDealSfx(); emitCb('blackjack:action', { action: 'hit' }); }}
                        >
                            Kart Çek (Hit)
                        </button>
                        <button
                            type="button"
                            className="bj-btn stand"
                            onClick={() => { playCheckSfx(); emitCb('blackjack:action', { action: 'stand' }); }}
                        >
                            Kal (Stand)
                        </button>
                        <button
                            type="button"
                            className="bj-btn double"
                            disabled={!snapshot.legalActions.canDouble}
                            onClick={() => { playChipSfx(); emitCb('blackjack:action', { action: 'double' }); }}
                        >
                            2x Double
                        </button>
                        <button
                            type="button"
                            className="bj-btn split"
                            disabled={!snapshot.legalActions.canSplit}
                            onClick={() => { playDealSfx(); emitCb('blackjack:action', { action: 'split' }); }}
                        >
                            Böl (Split)
                        </button>
                    </div>
                )}

                {mySeat && (
                    <button
                        type="button"
                        className="bj-pill-btn right"
                        onClick={() => emitCb('blackjack:stand')}
                    >
                        Ayağa Kalk
                    </button>
                )}
            </footer>
        </div>
    );
}
