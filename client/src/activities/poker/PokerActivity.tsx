import { useMemo, useRef, useState } from 'react';
import { ActionBar } from './ActionBar';
import { PlayingCard } from './PlayingCard';
import { isPokerSfxMuted, setPokerSfxMuted } from './pokerSfx';
import { PokerSeat } from './PokerSeat';
import { SettingsPopover } from './SettingsPopover';
import { usePokerActivity } from './usePokerActivity';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import { useStageScale } from '../shared/useStageScale';
import '../shared/activities-shared.css';
import './PokerActivity.css';

interface PokerActivityProps {
    socket: any;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap: Record<string, boolean>;
    onBackToHub?: () => void;
    onExit: () => void;
}

const PHASE_LABEL: Record<string, string> = {
    waiting: 'Oyuncu Bekleniyor',
    preflop: 'Pre-Flop',
    flop: 'Flop',
    turn: 'Turn',
    river: 'River',
    showdown: 'Showdown',
};

export function PokerActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap,
    onBackToHub,
    onExit,
}: PokerActivityProps) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLElement | null>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);
    const tableScale = useStageScale(stageRef, 920, 500, 12, 0.45, 1.2);
    const [sfxMuted, setSfxMuted] = useState<boolean>(() => isPokerSfxMuted());
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [fourColorDeck, setFourColorDeck] = useState<boolean>(() => {
        try {
            return localStorage.getItem('demirkiran-poker-4color') === 'true';
        } catch {
            return false;
        }
    });

    const {
        snapshot,
        errorMsg,
        preAction,
        setPreAction,
        seatEmojis,
        sit,
        startGame,
        stand,
        act,
        showCards,
        rebuy,
        updateSettings,
        addBot,
        removeBot,
        sendEmoji,
    } = usePokerActivity({ socket, roomId, userId, displayName });

    const toggleSfx = () => {
        const next = !sfxMuted;
        setSfxMuted(next);
        setPokerSfxMuted(next);
    };

    const toggleFourColor = () => {
        const next = !fourColorDeck;
        setFourColorDeck(next);
        try {
            localStorage.setItem('demirkiran-poker-4color', next ? 'true' : 'false');
        } catch { }
    };

    const pub = snapshot?.publicState || null;
    const priv = snapshot?.privateState || null;
    const mySeatIndex = priv?.mySeatIndex ?? null;
    const mySeat = mySeatIndex !== null && pub ? pub.seats[mySeatIndex] : null;
    const isHost = Boolean(pub && (!pub.hostUserId || pub.hostUserId === userId));
    const isHandActive = Boolean(pub && pub.phase !== 'waiting' && pub.phase !== 'showdown');
    const isShowdown = pub?.phase === 'showdown';
    const canShowCards = Boolean(
        pub &&
        pub.isUncontested &&
        mySeatIndex !== null &&
        pub.canShowCardsSeat === mySeatIndex,
    );

    const botCount = pub ? pub.seats.filter((s) => s?.isBot).length : 0;
    const emptySeatCount = pub ? pub.seats.filter((s) => s === null).length : 9;
    const seatedCount = 9 - emptySeatCount;

    const winnerBySeat = useMemo(() => {
        const map = new Map<number, any>();
        if (pub) {
            for (const w of pub.winners) {
                map.set(w.seatIndex, w);
            }
        }
        return map;
    }, [pub]);

    // Yerel oyuncu her zaman slot 0 (alt orta) olacak şekilde koltuk rotasyonu
    const seatRotationOffset = mySeatIndex !== null ? mySeatIndex : 0;

    return (
        <div className="pk-root" ref={rootRef}>
            {/* İnce Üst Kontrol Çubuğu */}
            <header className="pk-topbar">
                <div className="pk-topbar-left">
                    {onBackToHub && (
                        <button
                            type="button"
                            className="pk-icon-btn"
                            onClick={onBackToHub}
                            title="Oyunlar Menüsüne Dön"
                            style={{ width: 'auto', padding: '0 10px', fontSize: '0.75rem', fontWeight: 700 }}
                        >
                            ← Oyunlar
                        </button>
                    )}
                    <span className="pk-title-badge">♠</span>
                    <span className="pk-title-text">Texas Hold&apos;em Poker</span>
                    {pub && (
                        <>
                            <span className="pk-meta-pill">
                                El #{pub.handNumber || 0}
                            </span>
                            <span className={`pk-phase-pill phase-${pub.phase}`}>
                                {PHASE_LABEL[pub.phase] || pub.phase}
                            </span>
                            <span className="pk-meta-pill subtle">
                                {pub.settings.smallBlind}/{pub.settings.bigBlind} · {seatedCount}/9
                            </span>
                        </>
                    )}
                </div>

                <div className="pk-topbar-actions">
                    <button
                        type="button"
                        className={`pk-icon-btn ${sfxMuted ? 'is-muted' : ''}`}
                        onClick={toggleSfx}
                        title={sfxMuted ? 'Efekt seslerini aç' : 'Efekt seslerini kapat'}
                    >
                        {sfxMuted ? '🔇' : '🔊'}
                    </button>

                    <div className="pk-settings-anchor">
                        <button
                            type="button"
                            className={`pk-icon-btn ${settingsOpen ? 'active' : ''}`}
                            onClick={() => setSettingsOpen((v) => !v)}
                            title="Masa Ayarları"
                        >
                            ⚙️
                        </button>
                        {pub && (
                            <SettingsPopover
                                isOpen={settingsOpen}
                                isHost={isHost}
                                settings={pub.settings}
                                mySeat={mySeat}
                                botCount={botCount}
                                emptySeatCount={emptySeatCount}
                                fourColorDeck={fourColorDeck}
                                onToggleFourColorDeck={toggleFourColor}
                                onUpdateSettings={updateSettings}
                                onAddBot={addBot}
                                onRemoveBot={removeBot}
                                onRebuy={rebuy}
                                onClose={() => setSettingsOpen(false)}
                            />
                        )}
                    </div>

                    <button
                        type="button"
                        className="pk-icon-btn"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                    >
                        {isFullscreen ? '🗗' : '⛶'}
                    </button>

                    <button
                        type="button"
                        className="pk-exit-btn"
                        onClick={onExit}
                        title="Sesli odada kalarak poker ekranını kapat"
                    >
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {errorMsg && <div className="pk-toast-error">⚠️ {errorMsg}</div>}

            {/* Ana Sahne / Oval Masa */}
            <main className="pk-stage" ref={stageRef}>
                <div
                    className="pk-table-wrap act-stage-scaler"
                    style={{
                        width: 900,
                        height: 480,
                        minHeight: 480,
                        maxHeight: 'none',
                        flexShrink: 0,
                        transform: `scale(${tableScale})`,
                    }}
                >
                    <div className="pk-table-rail">
                        <div className="pk-table-felt">
                            <div className="pk-table-inner-line" />

                            {/* Orta Pot ve Toplum Kartları */}
                            <div className="pk-center-area">
                                <div className="pk-pot-display">
                                    <span className="pk-pot-label">POT</span>
                                    <span className="pk-chip-dot" />
                                    <span className="pk-pot-value">
                                        {(pub?.pot || 0).toLocaleString('en-US')}
                                    </span>
                                </div>

                                {pub && pub.sidePots.length > 1 && (
                                    <div className="pk-sidepots-row">
                                        {pub.sidePots.map((sp, idx) => (
                                            <span key={idx} className="pk-sidepot-pill">
                                                {idx === 0 ? 'Ana' : `Yan ${idx}`}: {sp.amount.toLocaleString('en-US')}
                                            </span>
                                        ))}
                                    </div>
                                )}

                                <div className="pk-community-cards">
                                    {[0, 1, 2, 3, 4].map((slot) => {
                                        const card = pub?.communityCards[slot];
                                        if (!card) {
                                            return <div key={slot} className="pk-card-slot" />;
                                        }
                                        return (
                                            <PlayingCard
                                                key={`${pub?.handNumber}-${card}`}
                                                card={card}
                                                size="lg"
                                                fourColorDeck={fourColorDeck}
                                                isWinning={Boolean(isShowdown && pub?.winningCards.includes(card))}
                                                isDimmed={Boolean(isShowdown && pub?.winningCards.length && !pub.winningCards.includes(card))}
                                                dealDelayMs={slot * 55}
                                            />
                                        );
                                    })}
                                </div>

                                {pub?.phase === 'waiting' && (
                                    <div className="pk-waiting-hint" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                                        {seatedCount < 2 ? (
                                            <span>Oyunun başlaması için en az 2 oyuncu veya bot gerekli</span>
                                        ) : isHost ? (
                                            <button
                                                type="button"
                                                className="pk-btn pk-btn-call"
                                                style={{ height: 34, padding: '0 16px', fontSize: '0.8rem' }}
                                                onClick={startGame}
                                            >
                                                👑 Oyunu Başlat
                                            </button>
                                        ) : (
                                            <span>Oda sahibinin oyunu başlatması bekleniyor...</span>
                                        )}
                                    </div>
                                )}

                                {pub?.phase === 'showdown' && pub.winners.length > 0 && (
                                    <div className="pk-showdown-summary">
                                        {pub.winners.map((w) => (
                                            <span key={w.seatIndex}>
                                                🏆 <strong>{w.displayName}</strong> +{w.amount.toLocaleString('en-US')} ({w.handName})
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 9 Koltuk */}
                    {pub &&
                        Array.from({ length: 9 }).map((_, visualSlot) => {
                            const seatIndex = (visualSlot + seatRotationOffset) % 9;
                            const seat = pub.seats[seatIndex];
                            const isSpeaking = Boolean(
                                seat && (speakingMap[seat.userId] || (seat.isBot ? false : speakingMap[seat.displayName])),
                            );
                            return (
                                <PokerSeat
                                    key={seatIndex}
                                    seatIndex={seatIndex}
                                    visualSlot={visualSlot}
                                    seat={seat}
                                    isMe={seatIndex === mySeatIndex}
                                    isDealer={pub.dealerSeat === seatIndex}
                                    isSmallBlind={pub.sbSeat === seatIndex}
                                    isBigBlind={pub.bbSeat === seatIndex}
                                    isActing={pub.actingSeat === seatIndex}
                                    isSpeaking={isSpeaking}
                                    turnDeadline={pub.turnDeadline}
                                    turnDurationMs={pub.turnDurationMs}
                                    myHoleCards={seatIndex === mySeatIndex ? (priv?.myHoleCards || null) : null}
                                    myHandStrength={seatIndex === mySeatIndex ? (priv?.myHandStrength || null) : null}
                                    winningCards={pub.winningCards}
                                    isShowdown={Boolean(isShowdown)}
                                    winnerInfo={winnerBySeat.get(seatIndex) || null}
                                    fourColorDeck={fourColorDeck}
                                    canSitHere={mySeatIndex === null}
                                    activeEmoji={seatEmojis[seatIndex]?.emoji || null}
                                    onSit={sit}
                                />
                            );
                        })}
                </div>
            </main>

            {/* Sabit Alt Aksiyon Barı */}
            <ActionBar
                mySeat={mySeat}
                legalActions={priv?.legalActions || null}
                pot={pub?.pot || 0}
                currentBet={pub?.currentBet || 0}
                isHandActive={isHandActive}
                canShowCards={canShowCards}
                startingChips={pub?.settings.startingChips || 10000}
                preAction={preAction}
                onPreActionChange={setPreAction}
                onAction={act}
                onShowCards={showCards}
                onRebuy={rebuy}
                onStand={stand}
                onSendEmoji={sendEmoji}
            />
        </div>
    );
}
