import { randomInt } from 'crypto';
import { Hand } from 'pokersolver';
import { PokerActionType } from '../types';
import { PokerEngine } from './poker-engine';

const RANK_VAL: Record<string, number> = {
    '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
    '9': 9, 'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
};

function preflopStrength(holeCards: string[]): number {
    const [c1, c2] = holeCards;
    const v1 = RANK_VAL[c1[0]] || 2;
    const v2 = RANK_VAL[c2[0]] || 2;
    const high = Math.max(v1, v2);
    const low = Math.min(v1, v2);
    const suited = c1[1] === c2[1];
    const gap = high - low;

    if (v1 === v2) {
        return Math.min(0.98, 0.52 + high * 0.032);
    }
    let score = (high * 0.035) + (low * 0.014);
    if (suited) score += 0.08;
    if (gap === 1) score += 0.05;
    if (gap === 2) score += 0.02;
    if (high >= 13 && low >= 10) score += 0.14;
    return Math.max(0.1, Math.min(0.88, score));
}

function postflopStrength(holeCards: string[], communityCards: string[]): number {
    try {
        const solved = Hand.solve([...holeCards, ...communityCards]);
        // pokersolver rank: 1 = High Card ... 9 = Straight Flush
        const map = [0.1, 0.25, 0.52, 0.72, 0.82, 0.88, 0.92, 0.95, 0.98, 0.99];
        return map[solved.rank] ?? 0.35;
    } catch {
        return 0.35;
    }
}

export function decideBotAction(
    engine: PokerEngine,
    seatIndex: number,
): { action: PokerActionType; amount?: number } {
    const legal = engine.getLegalActions(seatIndex);
    const seat = engine.getSeat(seatIndex);
    if (!legal || !seat || !seat.holeCards) {
        return { action: 'fold' };
    }

    const community = engine.getCommunityCards();
    const strength = community.length >= 3
        ? postflopStrength(seat.holeCards, community)
        : preflopStrength(seat.holeCards);

    const pot = Math.max(engine.getTotalPot(), 1);
    const potOdds = legal.callAmount > 0 ? legal.callAmount / (pot + legal.callAmount) : 0;
    const roll = randomInt(0, 100) / 100;

    // Bedava check varsa ara sıra bahis artır, genelde check yap
    if (legal.canCheck) {
        if (legal.canRaise && strength >= 0.72 && roll < 0.55) {
            const target = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(engine.getCurrentBet() + pot * 0.5)));
            return { action: 'raise', amount: target };
        }
        if (legal.canRaise && strength >= 0.55 && roll < 0.25) {
            return { action: 'raise', amount: legal.minRaiseTo };
        }
        return { action: 'check' };
    }

    // Bahis varsa pot oranına ve el gücüne göre karar ver
    if (strength >= 0.82 && legal.canRaise && roll < 0.65) {
        const target = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(engine.getCurrentBet() + pot * 0.75)));
        if (target >= legal.maxRaiseTo && strength >= 0.92) {
            return { action: 'all-in' };
        }
        return { action: 'raise', amount: target };
    }

    if (strength >= potOdds + 0.14 || (legal.callAmount <= engine.getSettings().bigBlind && strength >= 0.3)) {
        return { action: 'call' };
    }

    if (roll < 0.08 && strength >= 0.38) {
        return { action: 'call' };
    }

    return { action: 'fold' };
}
