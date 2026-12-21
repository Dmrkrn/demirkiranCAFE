interface PlayingCardProps {
    card?: string | null;
    faceDown?: boolean;
    size?: 'sm' | 'md' | 'lg';
    fourColorDeck?: boolean;
    isWinning?: boolean;
    isDimmed?: boolean;
    dealDelayMs?: number;
}

const SUIT_SYMBOL: Record<string, string> = {
    s: '♠',
    h: '♥',
    d: '♦',
    c: '♣',
};

const RANK_DISPLAY: Record<string, string> = {
    T: '10',
};

export function PlayingCard({
    card,
    faceDown = false,
    size = 'md',
    fourColorDeck = false,
    isWinning = false,
    isDimmed = false,
    dealDelayMs = 0,
}: PlayingCardProps) {
    if (faceDown || !card) {
        return (
            <div
                className={`pk-card pk-card-${size} pk-card-back ${isDimmed ? 'is-dimmed' : ''}`}
                style={{ animationDelay: `${dealDelayMs}ms` }}
                aria-label="Kapalı kart"
            >
                <div className="pk-card-back-inner" />
            </div>
        );
    }

    const rawRank = card.slice(0, -1).toUpperCase();
    const suit = card.slice(-1).toLowerCase();
    const rank = RANK_DISPLAY[rawRank] || rawRank;
    const symbol = SUIT_SYMBOL[suit] || suit;

    const suitColorClass = fourColorDeck
        ? `suit-4c-${suit}`
        : suit === 'h' || suit === 'd'
            ? 'suit-red'
            : 'suit-black';

    return (
        <div
            className={`pk-card pk-card-${size} pk-card-face ${suitColorClass} ${isWinning ? 'is-winning' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
            style={{ animationDelay: `${dealDelayMs}ms` }}
            aria-label={`${rank}${symbol}`}
        >
            <div className="pk-card-corner top">
                <span className="pk-card-rank">{rank}</span>
                <span className="pk-card-suit-sm">{symbol}</span>
            </div>
            <div className="pk-card-center">{symbol}</div>
            <div className="pk-card-corner bottom">
                <span className="pk-card-rank">{rank}</span>
                <span className="pk-card-suit-sm">{symbol}</span>
            </div>
        </div>
    );
}
