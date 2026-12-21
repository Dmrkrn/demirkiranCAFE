import { useEffect, useMemo, useState } from 'react';
import { LegalActions, PokerActionType, PreActionType, SeatPublicState } from './types';

interface ActionBarProps {
    mySeat: SeatPublicState | null;
    legalActions: LegalActions | null;
    pot: number;
    currentBet: number;
    isHandActive: boolean;
    canShowCards: boolean;
    startingChips: number;
    preAction: PreActionType;
    onPreActionChange: (next: PreActionType) => void;
    onAction: (action: PokerActionType, amount?: number) => void;
    onShowCards: () => void;
    onRebuy: () => void;
    onStand: () => void;
    onSendEmoji: (emoji: string) => void;
}

const QUICK_EMOJIS = ['🔥', '😂', '👏', '😎', '💀', '🤑'];

export function ActionBar({
    mySeat,
    legalActions,
    pot,
    currentBet,
    isHandActive,
    canShowCards,
    startingChips,
    preAction,
    onPreActionChange,
    onAction,
    onShowCards,
    onRebuy,
    onStand,
    onSendEmoji,
}: ActionBarProps) {
    const [raiseTo, setRaiseTo] = useState(0);

    useEffect(() => {
        if (legalActions && legalActions.canRaise) {
            setRaiseTo(legalActions.minRaiseTo);
        }
    }, [legalActions?.minRaiseTo, legalActions?.maxRaiseTo, legalActions?.canRaise]);

    const presets = useMemo(() => {
        if (!legalActions || !legalActions.canRaise) return [];
        const clamp = (val: number) =>
            Math.max(legalActions.minRaiseTo, Math.min(legalActions.maxRaiseTo, Math.round(val)));
        const effectivePot = pot + legalActions.callAmount;
        return [
            { label: 'Min', value: legalActions.minRaiseTo },
            { label: '½ Pot', value: clamp(currentBet + effectivePot * 0.5) },
            { label: 'Pot', value: clamp(currentBet + effectivePot) },
            { label: 'All-In', value: legalActions.maxRaiseTo },
        ];
    }, [legalActions, pot, currentBet]);

    const isWaitingForTurn = Boolean(
        mySeat &&
        isHandActive &&
        mySeat.inHand &&
        !mySeat.folded &&
        !mySeat.allIn &&
        !legalActions,
    );

    const needsRebuy = Boolean(
        mySeat &&
        mySeat.chips === 0 &&
        (!isHandActive || !mySeat.inHand || mySeat.folded),
    );

    return (
        <div className="pk-action-bar">
            {/* Sol: Hızlı emojiler */}
            <div className="pk-emoji-bar">
                {QUICK_EMOJIS.map((emoji) => (
                    <button
                        key={emoji}
                        type="button"
                        className="pk-emoji-btn"
                        onClick={() => onSendEmoji(emoji)}
                        title="Masaya emoji gönder"
                    >
                        {emoji}
                    </button>
                ))}
            </div>

            {/* Orta: Ana aksiyon kontrolleri */}
            <div className="pk-action-center">
                {!mySeat && (
                    <div className="pk-spectator-note">
                        👀 İzleyici modundasınız · Oynamak için boş bir <strong>+ Otur</strong> koltuğuna tıklayın
                    </div>
                )}

                {canShowCards && (
                    <button
                        type="button"
                        className="pk-btn pk-btn-show"
                        onClick={onShowCards}
                    >
                        🃏 Kartları Göster (Show Cards)
                    </button>
                )}

                {needsRebuy && (
                    <button
                        type="button"
                        className="pk-btn pk-btn-rebuy"
                        onClick={onRebuy}
                    >
                        ♻️ Ücretsiz Rebuy ({startingChips.toLocaleString('en-US')})
                    </button>
                )}

                {legalActions && (
                    <div className="pk-turn-controls">
                        <div className="pk-main-btns">
                            <button
                                type="button"
                                className="pk-btn pk-btn-fold"
                                onClick={() => onAction('fold')}
                            >
                                Fold
                            </button>

                            {legalActions.canCheck ? (
                                <button
                                    type="button"
                                    className="pk-btn pk-btn-check"
                                    onClick={() => onAction('check')}
                                >
                                    Check
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="pk-btn pk-btn-call"
                                    onClick={() => onAction('call')}
                                >
                                    Call {legalActions.callAmount.toLocaleString('en-US')}
                                </button>
                            )}

                            {legalActions.canRaise && (
                                <button
                                    type="button"
                                    className="pk-btn pk-btn-raise"
                                    onClick={() =>
                                        raiseTo >= legalActions.maxRaiseTo
                                            ? onAction('all-in')
                                            : onAction('raise', raiseTo)
                                    }
                                >
                                    {raiseTo >= legalActions.maxRaiseTo
                                        ? `All-In ${legalActions.maxRaiseTo.toLocaleString('en-US')}`
                                        : `Raise ${raiseTo.toLocaleString('en-US')}`}
                                </button>
                            )}
                        </div>

                        {legalActions.canRaise && (
                            <div className="pk-raise-panel">
                                <div className="pk-presets">
                                    {presets.map((p) => (
                                        <button
                                            key={p.label}
                                            type="button"
                                            className={`pk-preset-btn ${raiseTo === p.value ? 'active' : ''}`}
                                            onClick={() => setRaiseTo(p.value)}
                                        >
                                            {p.label}
                                        </button>
                                    ))}
                                </div>
                                <div className="pk-slider-row">
                                    <input
                                        type="range"
                                        className="pk-raise-slider"
                                        min={legalActions.minRaiseTo}
                                        max={legalActions.maxRaiseTo}
                                        step={Math.max(10, Math.min(50, legalActions.minRaiseTo))}
                                        value={raiseTo}
                                        onChange={(e) => setRaiseTo(Number(e.target.value))}
                                    />
                                    <span className="pk-raise-val">{raiseTo.toLocaleString('en-US')}</span>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {isWaitingForTurn && (
                    <div className="pk-preaction-row">
                        <span className="pk-preaction-label">Ön Hamle:</span>
                        <label className={`pk-preaction-chip ${preAction === 'check_fold' ? 'active' : ''}`}>
                            <input
                                type="checkbox"
                                checked={preAction === 'check_fold'}
                                onChange={() => onPreActionChange(preAction === 'check_fold' ? null : 'check_fold')}
                            />
                            <span>Check / Fold</span>
                        </label>
                        <label className={`pk-preaction-chip ${preAction === 'call_any' ? 'active' : ''}`}>
                            <input
                                type="checkbox"
                                checked={preAction === 'call_any'}
                                onChange={() => onPreActionChange(preAction === 'call_any' ? null : 'call_any')}
                            />
                            <span>Call Any</span>
                        </label>
                    </div>
                )}
            </div>

            {/* Sağ: Koltuktan kalk */}
            <div className="pk-action-right">
                {mySeat && (
                    <button
                        type="button"
                        className="pk-btn-subtle"
                        onClick={onStand}
                        title="Masadan kalkıp izleyici ol"
                    >
                        Ayağa Kalk
                    </button>
                )}
            </div>
        </div>
    );
}
