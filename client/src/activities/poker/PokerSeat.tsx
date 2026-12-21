import { useEffect, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { PlayingCard } from './PlayingCard';
import { SeatPublicState, WinnerSummary } from './types';

interface PokerSeatProps {
    seatIndex: number;
    visualSlot: number; // 0 = alt orta (yerel oyuncu)
    seat: SeatPublicState | null;
    isMe: boolean;
    isDealer: boolean;
    isSmallBlind: boolean;
    isBigBlind: boolean;
    isActing: boolean;
    isSpeaking: boolean;
    turnDeadline: number | null;
    turnDurationMs: number;
    myHoleCards: string[] | null;
    myHandStrength: string | null;
    winningCards: string[];
    isShowdown: boolean;
    winnerInfo: WinnerSummary | null;
    fourColorDeck: boolean;
    canSitHere: boolean;
    activeEmoji: string | null;
    onSit: (seatIndex: number) => void;
}

// Oval masa etrafında 9 koltuk pozisyonu (% olarak)
// Slot 0 her zaman alt ortada
export const SEAT_POSITIONS: Array<{ left: string; top: string; betX: number; betY: number }> = [
    { left: '50%', top: '88%', betX: 0, betY: -66 },    // 0: Alt orta (Ben)
    { left: '24%', top: '84%', betX: 44, betY: -56 },   // 1: Sol alt
    { left: '8%',  top: '62%', betX: 78, betY: -12 },   // 2: Sol orta-alt
    { left: '10%', top: '31%', betX: 74, betY: 32 },    // 3: Sol üst
    { left: '29%', top: '12%', betX: 30, betY: 58 },    // 4: Üst sol
    { left: '71%', top: '12%', betX: -30, betY: 58 },   // 5: Üst sağ
    { left: '90%', top: '31%', betX: -74, betY: 32 },   // 6: Sağ üst
    { left: '92%', top: '62%', betX: -78, betY: -12 },  // 7: Sağ orta-alt
    { left: '76%', top: '84%', betX: -44, betY: -56 },  // 8: Sağ alt
];

function getActionBadgeTone(action: string | null): string {
    if (!action) return '';
    const upper = action.toUpperCase();
    if (upper.includes('ALL-IN')) return 'is-allin';
    if (upper.includes('FOLD')) return 'is-fold';
    if (upper.includes('RAISE')) return 'is-raise';
    if (upper.includes('CALL')) return 'is-call';
    if (upper.includes('CHECK')) return 'is-check';
    return 'is-blind';
}

export function PokerSeat({
    seatIndex,
    visualSlot,
    seat,
    isMe,
    isDealer,
    isSmallBlind,
    isBigBlind,
    isActing,
    isSpeaking,
    turnDeadline,
    turnDurationMs,
    myHoleCards,
    myHandStrength,
    winningCards,
    isShowdown,
    winnerInfo,
    fourColorDeck,
    canSitHere,
    activeEmoji,
    onSit,
}: PokerSeatProps) {
    const pos = SEAT_POSITIONS[visualSlot] || SEAT_POSITIONS[0];
    const [remainingRatio, setRemainingRatio] = useState(1);
    const [remainingSec, setRemainingSec] = useState(0);

    useEffect(() => {
        if (!isActing || !turnDeadline || turnDurationMs <= 0) {
            setRemainingRatio(0);
            setRemainingSec(0);
            return;
        }
        const update = () => {
            const leftMs = Math.max(0, turnDeadline - Date.now());
            setRemainingRatio(Math.min(1, leftMs / turnDurationMs));
            setRemainingSec(Math.ceil(leftMs / 1000));
        };
        update();
        const id = setInterval(update, 80);
        return () => clearInterval(id);
    }, [isActing, turnDeadline, turnDurationMs]);

    if (!seat) {
        return (
            <div
                className="pk-seat pk-seat-empty"
                style={{ left: pos.left, top: pos.top }}
            >
                {canSitHere ? (
                    <button
                        type="button"
                        className="pk-sit-btn"
                        onClick={() => onSit(seatIndex)}
                        title={`Koltuk ${seatIndex + 1}'e otur`}
                    >
                        <span className="pk-sit-plus">+</span>
                        <span>Otur</span>
                    </button>
                ) : (
                    <div className="pk-empty-dot" aria-hidden="true" />
                )}
            </div>
        );
    }

    const cardsToShow = isMe
        ? (myHoleCards || seat.revealedCards)
        : seat.revealedCards;

    const showFaceUp = Boolean(cardsToShow && cardsToShow.length === 2);
    const showFaceDown = !showFaceUp && seat.hasCards && !seat.folded;
    const isWinner = Boolean(winnerInfo);
    const timerUrgent = isActing && remainingSec > 0 && remainingSec <= 5;
    const ringRadius = 31;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringOffset = ringCircumference * (1 - remainingRatio);

    return (
        <div
            className={`pk-seat ${isMe ? 'is-me' : ''} ${seat.folded ? 'is-folded' : ''} ${seat.disconnected ? 'is-disconnected' : ''} ${isActing ? 'is-acting' : ''} ${isWinner ? 'is-winner' : ''}`}
            style={{ left: pos.left, top: pos.top }}
        >
            {/* Pota doğru çıkan bahis çip etiketi */}
            {seat.bet > 0 && (
                <div
                    className="pk-bet-pill"
                    style={{ transform: `translate(${pos.betX}px, ${pos.betY}px)` }}
                >
                    <span className="pk-chip-dot" />
                    <span>{seat.bet.toLocaleString('en-US')}</span>
                </div>
            )}

            {/* Emoji balonu */}
            {activeEmoji && (
                <div className="pk-emoji-burst" aria-hidden="true">
                    {activeEmoji}
                </div>
            )}

            {/* Kazanan +X rozeti */}
            {winnerInfo && (
                <div className="pk-win-banner">
                    <span className="pk-win-amount">+{winnerInfo.amount.toLocaleString('en-US')}</span>
                    <span className="pk-win-hand">{winnerInfo.handName}</span>
                </div>
            )}

            {/* Oyuncunun kartları */}
            {(showFaceUp || showFaceDown) && (
                <div className={`pk-seat-cards ${isMe ? 'is-me-cards' : 'is-other-cards'}`}>
                    {showFaceUp && cardsToShow ? (
                        <>
                            <PlayingCard
                                card={cardsToShow[0]}
                                size={isMe ? 'md' : 'sm'}
                                fourColorDeck={fourColorDeck}
                                isWinning={isShowdown && winningCards.includes(cardsToShow[0])}
                                isDimmed={isShowdown && winningCards.length > 0 && !winningCards.includes(cardsToShow[0])}
                                dealDelayMs={0}
                            />
                            <PlayingCard
                                card={cardsToShow[1]}
                                size={isMe ? 'md' : 'sm'}
                                fourColorDeck={fourColorDeck}
                                isWinning={isShowdown && winningCards.includes(cardsToShow[1])}
                                isDimmed={isShowdown && winningCards.length > 0 && !winningCards.includes(cardsToShow[1])}
                                dealDelayMs={80}
                            />
                        </>
                    ) : (
                        <>
                            <PlayingCard faceDown size="sm" isDimmed={seat.folded} dealDelayMs={0} />
                            <PlayingCard faceDown size="sm" isDimmed={seat.folded} dealDelayMs={60} />
                        </>
                    )}
                </div>
            )}

            {/* Kendi el gücü rozeti */}
            {isMe && myHandStrength && seat.inHand && !seat.folded && (
                <div className="pk-hand-strength-pill">{myHandStrength}</div>
            )}

            {/* Avatar + Konuşma Halkası + Dairesel Süre Halkası */}
            <div className="pk-avatar-wrap">
                {isActing && (
                    <svg className="pk-timer-svg" viewBox="0 0 70 70">
                        <circle className="pk-timer-track" cx="35" cy="35" r={ringRadius} />
                        <circle
                            className={`pk-timer-progress ${timerUrgent ? 'is-urgent' : ''}`}
                            cx="35"
                            cy="35"
                            r={ringRadius}
                            strokeDasharray={ringCircumference}
                            strokeDashoffset={ringOffset}
                        />
                    </svg>
                )}
                <div className={`pk-avatar-ring ${isSpeaking ? 'is-speaking' : ''}`}>
                    <Avatar name={seat.displayName} size="lg" />
                </div>

                {/* D / SB / BB rozetleri */}
                <div className="pk-role-badges">
                    {isDealer && <span className="pk-role-badge is-dealer" title="Dealer">D</span>}
                    {isSmallBlind && <span className="pk-role-badge is-sb" title="Small Blind">SB</span>}
                    {isBigBlind && <span className="pk-role-badge is-bb" title="Big Blind">BB</span>}
                </div>
            </div>

            {/* İsim + Bakiye kartı */}
            <div className="pk-seat-plate">
                <div className="pk-seat-name-row">
                    <span className="pk-seat-name" title={seat.displayName}>{seat.displayName}</span>
                    {seat.isBot && <span className="pk-bot-tag">BOT</span>}
                </div>
                <div className="pk-seat-chips">
                    <span className="pk-chip-dot sm" />
                    <span>{seat.chips.toLocaleString('en-US')}</span>
                </div>
            </div>

            {/* Son hamle etiketi */}
            {seat.lastAction && (
                <div className={`pk-action-tag ${getActionBadgeTone(seat.lastAction)}`}>
                    {seat.lastAction}
                </div>
            )}
            {seat.disconnected && !seat.lastAction && (
                <div className="pk-action-tag is-fold">KOPTU</div>
            )}
        </div>
    );
}
