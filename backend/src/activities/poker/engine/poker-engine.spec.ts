import { Hand } from 'pokersolver';
import { PokerEngine } from './poker-engine';
import { calculateSidePots, distributePots } from './side-pot';

function makeDeterministicShuffle(orderedDeckTopFirst: string[]) {
    // PokerEngine deck.pop() kullandığı için istenen ilk dağıtılacak kartlar dizinin SONUNDA olmalı
    return (_cards: string[]) => [...orderedDeckTopFirst].reverse();
}

describe('PokerEngine & Side-Pot Unit Tests', () => {
    test('Heads-Up: dealer is SB, acts first preflop, acts last postflop', () => {
        const engine = new PokerEngine('main', { startingChips: 1000, smallBlind: 50, bigBlind: 100 });
        engine.seatPlayer('u1', 'Alice', 0);
        engine.seatPlayer('u2', 'Bob', 1);

        expect(engine.startHand(1000).ok).toBe(true);
        const pub = engine.getPublicState();

        expect(pub.dealerSeat).toBe(0);
        expect(pub.sbSeat).toBe(0);
        expect(pub.bbSeat).toBe(1);
        expect(pub.actingSeat).toBe(0); // Preflop'ta SB (Dealer) ilk oynar

        // SB call -> BB check -> flop
        expect(engine.applyAction(0, 'call', undefined, 2000).ok).toBe(true);
        expect(engine.getPublicState().actingSeat).toBe(1);
        expect(engine.applyAction(1, 'check', undefined, 3000).ok).toBe(true);

        const flopState = engine.getPublicState();
        expect(flopState.phase).toBe('flop');
        expect(flopState.communityCards).toHaveLength(3);
        expect(flopState.actingSeat).toBe(1); // Postflop'ta BB (non-dealer) ilk oynar
    });

    test('Multi-way all-in side-pot calculation and payout', () => {
        // 3 oyuncu: A (500 all-in, AA - en güçlü), B (1500 all-in, KK), C (2000 call 1500, QQ)
        const pots = calculateSidePots([
            { seatIndex: 0, totalBet: 500, folded: false },
            { seatIndex: 1, totalBet: 1500, folded: false },
            { seatIndex: 2, totalBet: 1500, folded: false },
        ]);

        expect(pots).toHaveLength(2);
        expect(pots[0]).toEqual({ amount: 1500, eligibleSeatIndices: [0, 1, 2] });
        expect(pots[1]).toEqual({ amount: 2000, eligibleSeatIndices: [1, 2] });

        const board = ['2s', '5d', '9c', 'Jd', '3h'];
        const solved = new Map([
            [0, Hand.solve(['As', 'Ah', ...board])],
            [1, Hand.solve(['Ks', 'Kh', ...board])],
            [2, Hand.solve(['Qs', 'Qh', ...board])],
        ]);

        const { payouts } = distributePots(pots, solved, [1, 2, 0]);
        expect(payouts.get(0)).toBe(1500); // A ana potu kazanır
        expect(payouts.get(1)).toBe(2000); // B yan potu kazanır
        expect(payouts.get(2)).toBeUndefined();
    });

    test('Split-pot and odd chip awarded clockwise from left of dealer', () => {
        const pots = calculateSidePots([
            { seatIndex: 0, totalBet: 100, folded: false },
            { seatIndex: 1, totalBet: 100, folded: false },
            { seatIndex: 2, totalBet: 101, folded: false }, // 301 tek sayı pot -> 150/150 + 1 odd chip
        ]);
        // 3. koltuğun 1 çipi tek başına yan pot olarak zaten geri döner, gerçek split için 100/100/100 + 301 potu direkt test et:
        const board = ['As', 'Ks', 'Qs', 'Js', '2d']; // Board royal-flush değil ama A-K-Q-J-T veya straight?
        // İki eşit straight (T ile) ve 101 chip'lik tek pot:
        const solved = new Map([
            [0, Hand.solve(['Th', '2c', ...board])],
            [1, Hand.solve(['Td', '3c', ...board])],
        ]);
        // Dealer = seat 0 -> left of dealer order: [1, 2, 0], seat 1 odd chip almalı!
        const { payouts } = distributePots(
            [{ amount: 201, eligibleSeatIndices: [0, 1] }],
            solved,
            [1, 2, 0],
        );
        expect(payouts.get(1)).toBe(101);
        expect(payouts.get(0)).toBe(100);
        expect(pots.reduce((acc, p) => acc + p.amount, 0)).toBe(301);
    });

    test('Validation rejects out-of-turn, illegal check, negative raise, and sub-minRaise', () => {
        const engine = new PokerEngine('main', { startingChips: 2000, smallBlind: 50, bigBlind: 100 });
        engine.seatPlayer('u1', 'Alice', 0);
        engine.seatPlayer('u2', 'Bob', 1);
        engine.startHand(1000);

        // Sıra 0'da, 1 hamle yapamaz
        expect(engine.applyAction(1, 'check').ok).toBe(false);
        // 0 bahis (100) varken check yapamaz
        expect(engine.applyAction(0, 'check').ok).toBe(false);
        // Negatif raise reddedilir
        expect(engine.applyAction(0, 'raise', -200).ok).toBe(false);
        // Minimum raiseTo 200 iken 150 reddedilir
        expect(engine.applyAction(0, 'raise', 150).ok).toBe(false);
        // Geçerli raiseTo 250 kabul edilir
        expect(engine.applyAction(0, 'raise', 250).ok).toBe(true);
    });

    test('Timeout auto-folds when facing bet and auto-checks when allowed', () => {
        const engine = new PokerEngine('main', { startingChips: 1000, smallBlind: 50, bigBlind: 100 });
        engine.seatPlayer('u1', 'Alice', 0);
        engine.seatPlayer('u2', 'Bob', 1);
        engine.startHand(1000);

        // Preflop SB (0) facing BB -> timeout fold olmalı ve el bitmeli
        const res = engine.handleTimeout(25000);
        expect(res.ok).toBe(true);
        expect(res.handEnded).toBe(true);
        expect(engine.getPublicState().winners[0].seatIndex).toBe(1);

        // Yeni el: SB call -> BB check hakkına sahipken timeout check yapmalı -> flop
        engine.startHand(30000);
        engine.applyAction(engine.getActingSeat()!, 'call');
        const bbTimeout = engine.handleTimeout(55000);
        expect(bbTimeout.ok).toBe(true);
        expect(engine.getPublicState().phase).toBe('flop');
    });

    test('Uncontested fold win hides winner cards until Show Cards is triggered', () => {
        const engine = new PokerEngine('main', { startingChips: 1000, smallBlind: 50, bigBlind: 100 });
        engine.seatPlayer('u1', 'Alice', 0);
        engine.seatPlayer('u2', 'Bob', 1);
        engine.startHand(1000);

        engine.applyAction(0, 'fold');
        const before = engine.getClientSnapshot('u1');
        expect(before.publicState.isUncontested).toBe(true);
        expect(before.publicState.canShowCardsSeat).toBe(1);
        expect(before.publicState.seats[1]?.revealedCards).toBeNull();

        expect(engine.revealWinnerCards(0)).toBe(false); // Sadece kazanan açabilir
        expect(engine.revealWinnerCards(1)).toBe(true);
        const after = engine.getClientSnapshot('u1');
        expect(after.publicState.seats[1]?.revealedCards).toHaveLength(2);
    });

    test('Private card isolation: opponent and spectator payloads never leak hole cards', () => {
        const riggedDeck = [
            'As', 'Kh', // seat 0 (SB)
            'Qd', 'Jc', // seat 1 (BB)
            '2s', '7d', '9c', 'Ts', '3h',
        ];
        const engine = new PokerEngine(
            'main',
            { startingChips: 1000, smallBlind: 50, bigBlind: 100 },
            makeDeterministicShuffle(riggedDeck),
        );
        engine.seatPlayer('u1', 'Alice', 0);
        engine.seatPlayer('u2', 'Bob', 1);
        engine.startHand(1000);

        const aliceSnap = engine.getClientSnapshot('u1');
        const bobSnap = engine.getClientSnapshot('u2');
        const spectatorSnap = engine.getClientSnapshot('spectator-99');

        expect(aliceSnap.privateState.myHoleCards).toEqual(['As', 'Kh']);
        expect(aliceSnap.publicState.seats[1]?.revealedCards).toBeNull();

        expect(bobSnap.privateState.myHoleCards).toEqual(['Qd', 'Jc']);
        expect(bobSnap.publicState.seats[0]?.revealedCards).toBeNull();

        expect(spectatorSnap.privateState.myHoleCards).toBeNull();
        expect(spectatorSnap.publicState.seats[0]?.revealedCards).toBeNull();
        expect(spectatorSnap.publicState.seats[1]?.revealedCards).toBeNull();

        // JSON serialized payload check
        const specJson = JSON.stringify(spectatorSnap);
        expect(specJson).not.toContain('As');
        expect(specJson).not.toContain('Qd');
    });

    test('Full hand runs deterministically to showdown and exposes winning 5 cards', () => {
        const riggedDeck = [
            'As', 'Ah', // seat 0
            'Ks', 'Kh', // seat 1
            'Ad', '7c', '2d', '9h', '3s',
        ];
        const engine = new PokerEngine(
            'main',
            { startingChips: 1000, smallBlind: 50, bigBlind: 100 },
            makeDeterministicShuffle(riggedDeck),
        );
        engine.seatPlayer('u1', 'Alice', 0);
        engine.seatPlayer('u2', 'Bob', 1);
        engine.startHand(1000);

        engine.applyAction(0, 'all-in');
        engine.applyAction(1, 'call');

        const pub = engine.getPublicState();
        expect(pub.phase).toBe('showdown');
        expect(pub.communityCards).toHaveLength(5);
        expect(pub.winners[0].seatIndex).toBe(0);
        expect(pub.winners[0].amount).toBe(2000);
        expect(pub.winners[0].handName).toBe('Three of a Kind');
        expect(pub.seats[0]?.chips).toBe(2000);
        expect(pub.seats[1]?.chips).toBe(0);
    });
});
