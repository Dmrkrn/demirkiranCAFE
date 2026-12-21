import { useCallback, useEffect, useRef, useState } from 'react';
import {
    playCheckSfx,
    playChipSfx,
    playDealSfx,
    playFlipSfx,
    playFoldSfx,
    playTurnWarnSfx,
    playWinSfx,
} from './pokerSfx';
import {
    PokerActionType,
    PokerClientSnapshot,
    PokerEmojiEvent,
    PokerSettings,
    PreActionType,
} from './types';

interface UsePokerActivityParams {
    socket: any;
    roomId: string;
    userId: string;
    displayName: string;
}

export function usePokerActivity({
    socket,
    roomId,
    userId,
    displayName,
}: UsePokerActivityParams) {
    const [snapshot, setSnapshot] = useState<PokerClientSnapshot | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [preAction, setPreAction] = useState<PreActionType>(null);
    const [seatEmojis, setSeatEmojis] = useState<Record<number, { emoji: string; id: string }>>({});

    const prevPhaseRef = useRef<string | null>(null);
    const prevHandRef = useRef<number>(0);
    const prevPotRef = useRef<number>(0);
    const prevLastActionSigRef = useRef<string>('');
    const preActionRef = useRef<PreActionType>(null);
    preActionRef.current = preAction;
    const warnedTurnRef = useRef<string | null>(null);
    const emojiTimersRef = useRef<Record<number, number>>({});

    const showToastError = useCallback((msg: string) => {
        setErrorMsg(msg);
        setTimeout(() => {
            setErrorMsg((curr) => (curr === msg ? null : curr));
        }, 3200);
    }, []);

    // Odaya/masaya katıl & çıkınca temizle
    useEffect(() => {
        if (!socket) return;

        const handleState = (next: PokerClientSnapshot) => {
            const pub = next.publicState;

            // SFX tetikleyicileri
            if (pub.handNumber > prevHandRef.current && pub.phase === 'preflop') {
                playDealSfx();
                setPreAction(null);
            } else if (prevPhaseRef.current && prevPhaseRef.current !== pub.phase) {
                if (pub.phase === 'flop' || pub.phase === 'turn' || pub.phase === 'river') {
                    playFlipSfx();
                } else if (pub.phase === 'showdown' && pub.winners.length > 0) {
                    playWinSfx();
                    setPreAction(null);
                }
            }

            // Aksiyon sesi
            const actionSig = pub.seats.map((s) => s?.lastAction || '').join('|');
            if (actionSig !== prevLastActionSigRef.current && prevPhaseRef.current === pub.phase) {
                const prevParts = prevLastActionSigRef.current.split('|');
                const nextParts = actionSig.split('|');
                for (let i = 0; i < nextParts.length; i++) {
                    if (nextParts[i] && nextParts[i] !== prevParts[i]) {
                        const upper = nextParts[i].toUpperCase();
                        if (upper.includes('FOLD')) playFoldSfx();
                        else if (upper.includes('CHECK')) playCheckSfx();
                        else if (upper.includes('CALL') || upper.includes('RAISE') || upper.includes('ALL-IN')) playChipSfx();
                    }
                }
            }

            prevHandRef.current = pub.handNumber;
            prevPhaseRef.current = pub.phase;
            prevPotRef.current = pub.pot;
            prevLastActionSigRef.current = actionSig;

            setSnapshot(next);
        };

        const handleEmoji = (payload: PokerEmojiEvent) => {
            if (payload.seatIndex === null || payload.seatIndex === undefined) return;
            const seatIdx = payload.seatIndex;
            setSeatEmojis((prev) => ({
                ...prev,
                [seatIdx]: { emoji: payload.emoji, id: payload.id },
            }));
            if (emojiTimersRef.current[seatIdx]) {
                window.clearTimeout(emojiTimersRef.current[seatIdx]);
            }
            emojiTimersRef.current[seatIdx] = window.setTimeout(() => {
                setSeatEmojis((prev) => {
                    const copy = { ...prev };
                    if (copy[seatIdx]?.id === payload.id) {
                        delete copy[seatIdx];
                    }
                    return copy;
                });
            }, 2200);
        };

        socket.on('poker:state', handleState);
        socket.on('poker:emoji', handleEmoji);

        socket.emit('poker:join', { roomId, userId, displayName }, (res: any) => {
            if (res?.snapshot) {
                handleState(res.snapshot);
            }
        });

        const timersRef = emojiTimersRef.current;
        return () => {
            socket.off('poker:state', handleState);
            socket.off('poker:emoji', handleEmoji);
            socket.emit('poker:leave-view');
            Object.values(timersRef).forEach((id) => window.clearTimeout(id));
        };
    }, [socket, roomId, userId, displayName]);

    // Pre-Action otomatik uygulama
    useEffect(() => {
        if (!socket || !snapshot?.privateState.legalActions) return;
        const choice = preActionRef.current;
        if (!choice) return;

        const legal = snapshot.privateState.legalActions;
        setPreAction(null);

        if (choice === 'check_fold') {
            socket.emit('poker:action', { action: legal.canCheck ? 'check' : 'fold' });
        } else if (choice === 'call_any') {
            socket.emit('poker:action', { action: legal.canCheck ? 'check' : 'call' });
        }
    }, [socket, snapshot?.privateState.legalActions]);

    // Son 5 saniye uyarısı (sadece sıra bizdeyken)
    useEffect(() => {
        const pub = snapshot?.publicState;
        const mySeat = snapshot?.privateState.mySeatIndex;
        if (!pub || mySeat === null || mySeat === undefined || pub.actingSeat !== mySeat || !pub.turnDeadline) {
            warnedTurnRef.current = null;
            return;
        }
        const turnKey = `${pub.handNumber}-${pub.phase}-${pub.turnDeadline}`;
        const msUntilWarn = pub.turnDeadline - Date.now() - 5000;
        if (msUntilWarn <= 0) {
            if (warnedTurnRef.current !== turnKey) {
                warnedTurnRef.current = turnKey;
                playTurnWarnSfx();
            }
            return;
        }
        const timer = window.setTimeout(() => {
            if (warnedTurnRef.current !== turnKey) {
                warnedTurnRef.current = turnKey;
                playTurnWarnSfx();
            }
        }, msUntilWarn);
        return () => window.clearTimeout(timer);
    }, [snapshot?.publicState.handNumber, snapshot?.publicState.phase, snapshot?.publicState.turnDeadline, snapshot?.publicState.actingSeat, snapshot?.privateState.mySeatIndex]);

    const emitWithFeedback = useCallback(
        (event: string, data?: any) => {
            if (!socket) return;
            socket.emit(event, data, (res: any) => {
                if (res && res.ok === false && res.error) {
                    showToastError(res.error);
                }
            });
        },
        [socket, showToastError],
    );

    const sit = useCallback((seatIndex: number) => emitWithFeedback('poker:sit', { seatIndex }), [emitWithFeedback]);
    const startGame = useCallback(() => emitWithFeedback('poker:start'), [emitWithFeedback]);
    const stand = useCallback(() => { setPreAction(null); emitWithFeedback('poker:stand'); }, [emitWithFeedback]);
    const act = useCallback((action: PokerActionType, amount?: number) => {
        setPreAction(null);
        emitWithFeedback('poker:action', { action, amount });
    }, [emitWithFeedback]);
    const showCards = useCallback(() => emitWithFeedback('poker:show-cards'), [emitWithFeedback]);
    const rebuy = useCallback(() => emitWithFeedback('poker:rebuy'), [emitWithFeedback]);
    const updateSettings = useCallback((patch: Partial<PokerSettings>) => emitWithFeedback('poker:update-settings', patch), [emitWithFeedback]);
    const addBot = useCallback(() => emitWithFeedback('poker:add-bot'), [emitWithFeedback]);
    const removeBot = useCallback(() => emitWithFeedback('poker:remove-bot'), [emitWithFeedback]);
    const sendEmoji = useCallback((emoji: string) => emitWithFeedback('poker:emoji', { emoji }), [emitWithFeedback]);

    return {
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
    };
}
