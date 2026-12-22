import { BlackjackEngine, evaluate21Plus3, evaluatePerfectPairs } from './blackjack-engine';

describe('Blackjack side bets (Perfect Pairs & 21+3)', () => {
    test('evaluatePerfectPairs returns correct payouts', () => {
        expect(evaluatePerfectPairs(['Kh', 'Kh'])).toEqual({ label: 'Mükemmel Çift', multiplier: 25 });
        expect(evaluatePerfectPairs(['Kh', 'Kd'])).toEqual({ label: 'Renkli Çift', multiplier: 12 });
        expect(evaluatePerfectPairs(['Kh', 'Ks'])).toEqual({ label: 'Karışık Çift', multiplier: 6 });
        expect(evaluatePerfectPairs(['Kh', 'Qh'])).toBeNull();
    });

    test('evaluate21Plus3 returns correct payouts including A-2-3 and Q-K-A straights', () => {
        expect(evaluate21Plus3(['7h', '7h', '7h'])).toEqual({ label: 'Aynı Takım Üçlü', multiplier: 100 });
        expect(evaluate21Plus3(['5h', '6h', '7h'])).toEqual({ label: 'Sıralı Floş', multiplier: 40 });
        expect(evaluate21Plus3(['7h', '7s', '7d'])).toEqual({ label: 'Üçlü', multiplier: 30 });
        expect(evaluate21Plus3(['Qs', 'Kh', 'Ad'])).toEqual({ label: 'Kent', multiplier: 10 });
        expect(evaluate21Plus3(['As', '2h', '3d'])).toEqual({ label: 'Kent', multiplier: 10 });
        expect(evaluate21Plus3(['2h', '9h', 'Kh'])).toEqual({ label: 'Floş', multiplier: 5 });
        expect(evaluate21Plus3(['2h', '9s', 'Kd'])).toBeNull();
    });

    test('engine deducts and settles Perfect Pairs & 21+3 side bets immediately on deal', () => {
        const e = new BlackjackEngine('test-sb');
        e.sit('u1', 'Ali');
        e.startBettingPhase();
        // pop sırası: p1='Kh', p2='Kh', dealer1='Kh', dealer2='7c'
        (e as any).shoe = [...Array(40).fill('2c'), '7c', 'Kh', 'Kh', 'Kh'];

        const betRes = e.setBet('u1', 100, true, { perfectPairs: 50, twentyOnePlusThree: 50 });
        expect(betRes.ok).toBe(true);
        expect(betRes.allLocked).toBe(true);

        const dealRes = e.dealRound();
        expect(dealRes.ok).toBe(true);

        const snap = e.getSnapshot('u1');
        const seat = snap.publicState.seats[0]!;
        expect(seat.chips).toBe(10000 - 200 + 50 * 26 + 50 * 101);
        expect(seat.sideBetResults).toHaveLength(2);
        expect(seat.sideBetResults[0].label).toBe('Mükemmel Çift');
        expect(seat.sideBetResults[0].payout).toBe(50 * 26);
        expect(seat.sideBetResults[1].label).toBe('Aynı Takım Üçlü');
        expect(seat.sideBetResults[1].payout).toBe(50 * 101);
    });

    test('engine rejects invalid side bet amount below minimum', () => {
        const e = new BlackjackEngine('test-sb-invalid');
        e.sit('u1', 'Ali');
        e.startBettingPhase();
        const res = e.setBet('u1', 100, false, { perfectPairs: 30 });
        expect(res.ok).toBe(false);
    });
});
