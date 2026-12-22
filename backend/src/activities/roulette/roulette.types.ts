export type RoulettePhase = 'waiting' | 'betting' | 'spinning' | 'payout';

export type RouletteBet =
    | { kind: 'straight'; number: number; amount: number }
    | { kind: 'dozen'; dozen: 1 | 2 | 3; amount: number }
    | { kind: 'column'; column: 1 | 2 | 3; amount: number }
    | { kind: 'color'; color: 'red' | 'black'; amount: number }
    | { kind: 'parity'; parity: 'even' | 'odd'; amount: number }
    | { kind: 'half'; half: 'low' | 'high'; amount: number };

export interface RoulettePlayerState {
    userId: string;
    displayName: string;
    color: string;
    chips: number;
    bets: RouletteBet[];
    lastBets: RouletteBet[];
    lastWin: number;
    lastNet: number;
    totalStaked: number;
    disconnected: boolean;
}

export interface RouletteSnapshot {
    roomId: string;
    roundNumber: number;
    phase: RoulettePhase;
    hostUserId: string | null;
    phaseDeadline: number | null;
    spinId: number;
    winningNumber: number | null;
    history: number[];
    players: RoulettePlayerState[];
}

export const RED_NUMBERS = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function getRouletteNumberColor(n: number): 'green' | 'red' | 'black' {
    if (n === 0) return 'green';
    return RED_NUMBERS.has(n) ? 'red' : 'black';
}

export function calculateBetReturn(bet: RouletteBet, winningNumber: number): number {
    if (bet.kind === 'straight') {
        return bet.number === winningNumber ? bet.amount * 36 : 0;
    }
    if (winningNumber === 0) return 0; // 0 (yeşil) tüm dış bahisleri yener

    if (bet.kind === 'color') {
        return getRouletteNumberColor(winningNumber) === bet.color ? bet.amount * 2 : 0;
    }
    if (bet.kind === 'parity') {
        const isEven = winningNumber % 2 === 0;
        return (bet.parity === 'even' ? isEven : !isEven) ? bet.amount * 2 : 0;
    }
    if (bet.kind === 'half') {
        const isLow = winningNumber >= 1 && winningNumber <= 18;
        return (bet.half === 'low' ? isLow : !isLow) ? bet.amount * 2 : 0;
    }
    if (bet.kind === 'dozen') {
        const dozen = Math.ceil(winningNumber / 12);
        return dozen === bet.dozen ? bet.amount * 3 : 0;
    }
    if (bet.kind === 'column') {
        const col = winningNumber % 3 === 0 ? 3 : (winningNumber % 3);
        return col === bet.column ? bet.amount * 3 : 0;
    }
    return 0;
}
