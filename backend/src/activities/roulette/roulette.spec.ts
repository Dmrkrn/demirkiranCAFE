import { calculateBetReturn, getRouletteNumberColor } from './roulette.types';

describe('European Roulette payout engine', () => {
    test('Straight bet pays 36x total (35:1 profit) on exact match', () => {
        expect(calculateBetReturn({ kind: 'straight', number: 17, amount: 100 }, 17)).toBe(3600);
        expect(calculateBetReturn({ kind: 'straight', number: 0, amount: 100 }, 0)).toBe(3600);
        expect(calculateBetReturn({ kind: 'straight', number: 17, amount: 100 }, 18)).toBe(0);
    });

    test('Zero (green) beats all outside bets', () => {
        expect(getRouletteNumberColor(0)).toBe('green');
        expect(calculateBetReturn({ kind: 'color', color: 'red', amount: 500 }, 0)).toBe(0);
        expect(calculateBetReturn({ kind: 'color', color: 'black', amount: 500 }, 0)).toBe(0);
        expect(calculateBetReturn({ kind: 'parity', parity: 'even', amount: 500 }, 0)).toBe(0);
        expect(calculateBetReturn({ kind: 'dozen', dozen: 1, amount: 500 }, 0)).toBe(0);
        expect(calculateBetReturn({ kind: 'column', column: 1, amount: 500 }, 0)).toBe(0);
        expect(calculateBetReturn({ kind: 'half', half: 'low', amount: 500 }, 0)).toBe(0);
    });

    test('Dozen, column, color, parity, and half bets pay correct multipliers', () => {
        expect(calculateBetReturn({ kind: 'color', color: 'red', amount: 200 }, 19)).toBe(400);
        expect(calculateBetReturn({ kind: 'color', color: 'black', amount: 200 }, 20)).toBe(400);
        expect(calculateBetReturn({ kind: 'parity', parity: 'odd', amount: 200 }, 21)).toBe(400);
        expect(calculateBetReturn({ kind: 'half', half: 'high', amount: 200 }, 25)).toBe(400);
        expect(calculateBetReturn({ kind: 'dozen', dozen: 2, amount: 100 }, 15)).toBe(300);
        expect(calculateBetReturn({ kind: 'column', column: 3, amount: 100 }, 36)).toBe(300);
    });
});
