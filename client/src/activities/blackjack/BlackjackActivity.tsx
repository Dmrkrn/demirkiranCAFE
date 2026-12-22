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

interface BlackjackSeatState {
    seatIndex: number;
    userId: string;
    displayName: string;
    isBot: boolean;
    chips: number;
    pendingBet: number;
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
                if (phase === 'playing') playDealSfx();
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

                {mySeat && pub?.phase === 'betting' && !mySeat.betLocked && mySeat.chips >= pub.minBet && (
                    <div className="bj-bet-controls">
                        <div className="bj-chip-btns">
                            {CHIP_VALUES.map((val) => (
                                <button
                                    key={val}
                                    type="button"
                                    className="bj-chip-btn"
                                    onClick={() => {
                                        playChipSfx();
                                        setDraftBet((prev) => Math.min(pub.maxBet, Math.min(mySeat.chips, prev + val)));
                                    }}
                                >
                                    +{val}
                                </button>
                            ))}
                            <button
                                type="button"
                                className="bj-chip-btn clear"
                                onClick={() => setDraftBet(pub.minBet)}
                            >
                                Sıfırla ({pub.minBet})
                            </button>
                        </div>
                        <button
                            type="button"
                            className="bj-btn primary"
                            onClick={() => {
                                playChipSfx();
                                emitCb('blackjack:bet', { amount: Math.min(mySeat.chips, Math.max(pub.minBet, draftBet)), lock: true });
                            }}
                        >
                            Bahsi Onayla ({Math.min(mySeat.chips, Math.max(pub.minBet, draftBet))})
                        </button>
                    </div>
                )}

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
