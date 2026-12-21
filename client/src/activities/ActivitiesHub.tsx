import './ActivitiesHub.css';

export type ActivityKey = 'poker' | 'blackjack' | 'isim-sehir' | 'chess' | 'minigolf';

export interface ActivityStatusInfo {
    active: boolean;
    participantCount: number;
    phaseLabel: string;
}

export interface RoomOverviewPayload {
    roomId: string;
    hostUserId: string | null;
    hostDisplayName: string | null;
    activities: Record<ActivityKey, ActivityStatusInfo>;
}

interface ActivitiesHubProps {
    overview: RoomOverviewPayload | null;
    myUserId: string;
    onSelect: (game: ActivityKey) => void;
    onClose: () => void;
}

const GAME_CARDS: Array<{
    key: ActivityKey;
    title: string;
    icon: string;
    players: string;
    accent: string;
    desc: string;
}> = [
    {
        key: 'poker',
        title: "Texas Hold'em Poker",
        icon: '♠',
        players: '2–9 Kişi',
        accent: 'linear-gradient(135deg, #145c4c, #0f766e)',
        desc: 'Discord Poker Night tarzı masa, bot desteği, yan potlar, 4-renkli deste ve anlık el gücü.',
    },
    {
        key: 'blackjack',
        title: 'Blackjack 21',
        icon: '21',
        players: '1–7 Kişi',
        accent: 'linear-gradient(135deg, #b45309, #d97706)',
        desc: 'Klasik 6 desteli kasa kuralları: Hit, Stand, Double, Split ve 3:2 Blackjack ödemesi.',
    },
    {
        key: 'isim-sehir',
        title: 'İsim Şehir Hayvan',
        icon: 'A-Z',
        players: '2–12 Kişi',
        accent: 'linear-gradient(135deg, #7c3aed, #db2777)',
        desc: 'Yerleşik Türkçe sözlükle otomatik kontrol ve şüpheli kelimeler için 20 saniyelik hızlı oylama.',
    },
    {
        key: 'chess',
        title: 'Satranç',
        icon: '♞',
        players: '2 Kişi + İzleyici',
        accent: 'linear-gradient(135deg, #334155, #0f766e)',
        desc: 'Tam kurallı satranç tahtası, legal hamle göstergeleri, terfi seçici, saat ve hamle kaydı.',
    },
    {
        key: 'minigolf',
        title: 'Mini Golf',
        icon: '⛳',
        players: '1–8 Kişi',
        accent: 'linear-gradient(135deg, #15803d, #059669)',
        desc: 'Putt Party tarzı 9 delikli parkur: kum, su engelleri, pinball tamponlar ve hızlandırıcılar.',
    },
];

export function ActivitiesHub({ overview, myUserId, onSelect, onClose }: ActivitiesHubProps) {
    const isMeHost = Boolean(overview?.hostUserId && overview.hostUserId === myUserId);

    return (
        <div className="ah-root">
            <header className="ah-header">
                <div className="ah-title-wrap">
                    <span className="ah-icon">🎮</span>
                    <div>
                        <h2>Oyunlar &amp; Aktiviteler</h2>
                        <span className="ah-sub">
                            Sesli sohbet kesilmeden odadakilerle anında oyna
                        </span>
                    </div>
                </div>

                <div className="ah-header-right">
                    {overview?.hostDisplayName && (
                        <span className={`ah-host-pill ${isMeHost ? 'me' : ''}`}>
                            👑 Oda Sahibi: {overview.hostDisplayName}{isMeHost ? ' (Sen)' : ''}
                        </span>
                    )}
                    <button type="button" className="ah-close-btn" onClick={onClose}>
                        Sahneye Dön
                    </button>
                </div>
            </header>

            <div className="ah-grid">
                {GAME_CARDS.map((game) => {
                    const info = overview?.activities?.[game.key];
                    const isActive = Boolean(info?.active);
                    return (
                        <button
                            key={game.key}
                            type="button"
                            className={`ah-card ${isActive ? 'is-active' : ''}`}
                            onClick={() => onSelect(game.key)}
                        >
                            <div className="ah-card-top">
                                <span className="ah-card-icon" style={{ background: game.accent }}>
                                    {game.icon}
                                </span>
                                <div className="ah-badges">
                                    <span className="ah-players-pill">{game.players}</span>
                                    {isActive && (
                                        <span className="ah-live-pill">
                                            ● {info?.participantCount || 0} · {info?.phaseLabel}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <h3 className="ah-card-title">{game.title}</h3>
                            <p className="ah-card-desc">{game.desc}</p>
                            <span className="ah-card-cta">
                                {isActive ? 'Katıl / İzle →' : 'Oyunu Aç →'}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
