import { randomInt } from 'crypto';
import {
    BlackjackActionType,
    BlackjackHandState,
    BlackjackLegalActions,
    BlackjackPhase,
    BlackjackPublicState,
    BlackjackSeatState,
    BlackjackSnapshot,
} from './blackjack.types';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const SUITS = ['s', 'h', 'd', 'c'];
const MAX_SEATS = 7;
const MIN_BET = 50;
const MAX_BET = 5000;
const STARTING_CHIPS = 10000;
const BOT_NAMES = ['Kasa Dostu', 'Bot Elif', 'Bot Emre', 'Bot Selin', 'Bot Deniz', 'Bot Can'];

function createShoe(numDecks = 6): string[] {
    const cards: string[] = [];
    for (let d = 0; d < numDecks; d++) {
        for (const r of RANKS) {
            for (const s of SUITS) {
                cards.push(`${r}${s}`);
            }
        }
    }
    for (let i = cards.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        const t = cards[i];
        cards[i] = cards[j];
        cards[j] = t;
    }
    return cards;
}

export function cardPointValue(card: string): number {
    const r = card[0];
    if (r === 'A') return 11;
    if (r === 'K' || r === 'Q' || r === 'J' || r === 'T') return 10;
    return parseInt(r, 10) || 0;
}

export function evaluateBjHand(cards: string[]): { value: number; isSoft: boolean } {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
        if (c[0] === 'A') {
            aces++;
            total += 11;
        } else {
            total += cardPointValue(c);
        }
    }
    while (total > 21 && aces > 0) {
        total -= 10;
        aces--;
    }
    return { value: total, isSoft: aces > 0 && total <= 21 };
}

function makeHand(cards: string[], bet: number, isSplit = false): BlackjackHandState {
    const { value, isSoft } = evaluateBjHand(cards);
    const isBlackjack = !isSplit && cards.length === 2 && value === 21;
    return {
        cards,
        bet,
        value,
        isSoft,
        isBlackjack,
        isSplit,
        doubled: false,
        stood: false,
        busted: value > 21,
        outcome: null,
        payoutDelta: 0,
    };
}

export class BlackjackEngine {
    public readonly roomId: string;
    private phase: BlackjackPhase = 'waiting';
    private roundNumber = 0;
    private shoe: string[] = createShoe(6);
    private seats: (BlackjackSeatState | null)[] = Array(MAX_SEATS).fill(null);
    private dealerCards: string[] = [];
    private dealerHoleHidden = true;
    private actingSeat: number | null = null;
    private actingHandIndex = 0;
    private phaseDeadline: number | null = null;
    private hostUserId: string | null = null;
    private botCounter = 0;

    constructor(roomId: string) {
        this.roomId = roomId;
    }

    public setHostUserId(userId: string | null): void {
        this.hostUserId = userId;
    }

    public getPhase(): BlackjackPhase {
        return this.phase;
    }

    public getActingSeat(): number | null {
        return this.actingSeat;
    }

    public getSeat(seatIndex: number): BlackjackSeatState | null {
        return this.seats[seatIndex] || null;
    }

    public getSeatedCount(): number {
        return this.seats.filter((s) => s !== null).length;
    }

    public getConnectedHumanCount(): number {
        return this.seats.filter((s) => s !== null && !s.isBot && !s.disconnected).length;
    }

    public findSeatIndex(userId: string): number {
        return this.seats.findIndex((s) => s !== null && s.userId === userId);
    }

    public getPhaseDeadline(): number | null {
        return this.phaseDeadline;
    }

    public setPhaseDeadline(ts: number | null): void {
        this.phaseDeadline = ts;
    }

    private draw(): string {
        if (this.shoe.length < 20) {
            this.shoe = createShoe(6);
        }
        return this.shoe.pop()!;
    }

    public sit(userId: string, displayName: string, preferredSeat?: number): { ok: boolean; error?: string } {
        const existing = this.findSeatIndex(userId);
        if (existing >= 0) {
            const seat = this.seats[existing]!;
            seat.disconnected = false;
            seat.displayName = displayName;
            return { ok: true };
        }
        let target = -1;
        if (
            preferredSeat !== undefined &&
            Number.isInteger(preferredSeat) &&
            preferredSeat >= 0 &&
            preferredSeat < MAX_SEATS &&
            this.seats[preferredSeat] === null
        ) {
            target = preferredSeat;
        } else {
            target = this.seats.findIndex((s) => s === null);
        }
        if (target < 0) return { ok: false, error: 'Masa dolu (maksimum 7 oyuncu).' };

        this.seats[target] = {
            seatIndex: target,
            userId,
            displayName,
            isBot: false,
            chips: STARTING_CHIPS,
            pendingBet: 0,
            betLocked: false,
            disconnected: false,
            hands: [],
        };
        return { ok: true };
    }

    public stand(userId: string): { ok: boolean } {
        const idx = this.findSeatIndex(userId);
        if (idx < 0) return { ok: false };
        const wasActing = this.actingSeat === idx;
        this.seats[idx] = null;
        if (this.phase === 'playing' && wasActing) {
            this.advanceToNextHand();
        }
        if (this.getSeatedCount() === 0) {
            this.resetToWaiting();
        }
        return { ok: true };
    }

    public markDisconnected(userId: string): void {
        const idx = this.findSeatIndex(userId);
        if (idx < 0) return;
        this.seats[idx]!.disconnected = true;
    }

    public reconnect(userId: string, displayName?: string): boolean {
        const idx = this.findSeatIndex(userId);
        if (idx < 0) return false;
        this.seats[idx]!.disconnected = false;
        if (displayName) this.seats[idx]!.displayName = displayName;
        return true;
    }

    public addBot(): { ok: boolean; error?: string } {
        const empty = this.seats.findIndex((s) => s === null);
        if (empty < 0) return { ok: false, error: 'Boş koltuk yok.' };
        const name = BOT_NAMES[this.botCounter % BOT_NAMES.length];
        this.botCounter++;
        this.seats[empty] = {
            seatIndex: empty,
            userId: `bj-bot-${Date.now()}-${this.botCounter}`,
            displayName: name,
            isBot: true,
            chips: STARTING_CHIPS,
            pendingBet: 100,
            betLocked: true,
            disconnected: false,
            hands: [],
        };
        return { ok: true };
    }

    public removeBot(): { ok: boolean } {
        for (let i = MAX_SEATS - 1; i >= 0; i--) {
            if (this.seats[i]?.isBot) {
                return this.stand(this.seats[i]!.userId);
            }
        }
        return { ok: false };
    }

    public rebuy(userId: string): { ok: boolean; error?: string } {
        const idx = this.findSeatIndex(userId);
        if (idx < 0) return { ok: false, error: 'Önce masaya oturun.' };
        const seat = this.seats[idx]!;
        if (this.phase === 'playing' && seat.hands.length > 0) {
            return { ok: false, error: 'El bitmeden çip yüklenemez.' };
        }
        if (seat.chips >= MIN_BET) {
            return { ok: false, error: 'Bakiyeniz oynamak için yeterli.' };
        }
        seat.chips = STARTING_CHIPS;
        return { ok: true };
    }

    public resetToWaiting(): void {
        this.phase = 'waiting';
        this.actingSeat = null;
        this.actingHandIndex = 0;
        this.dealerCards = [];
        this.dealerHoleHidden = true;
        this.phaseDeadline = null;
        for (const s of this.seats) {
            if (!s) continue;
            s.hands = [];
            s.pendingBet = s.isBot ? 100 : 0;
            s.betLocked = s.isBot;
        }
    }

    public startBettingPhase(now = Date.now()): { ok: boolean; error?: string } {
        if (this.getSeatedCount() < 1) {
            return { ok: false, error: 'Başlamak için en az 1 oyuncu oturmalı.' };
        }
        if (this.shoe.length < 52) {
            this.shoe = createShoe(6);
        }
        this.phase = 'betting';
        this.dealerCards = [];
        this.dealerHoleHidden = true;
        this.actingSeat = null;
        this.actingHandIndex = 0;
        this.phaseDeadline = now + 15000;

        for (const s of this.seats) {
            if (!s) continue;
            s.hands = [];
            if (s.isBot) {
                if (s.chips < MIN_BET) s.chips = STARTING_CHIPS;
                s.pendingBet = Math.min(100, s.chips);
                s.betLocked = true;
            } else {
                s.pendingBet = 0;
                s.betLocked = false;
            }
        }
        return { ok: true };
    }

    public setBet(userId: string, amount: number, lock = false): { ok: boolean; error?: string; allLocked?: boolean } {
        if (this.phase !== 'betting') return { ok: false, error: 'Şu an bahis aşamasında değil.' };
        const idx = this.findSeatIndex(userId);
        if (idx < 0) return { ok: false, error: 'Önce masaya oturun.' };
        const seat = this.seats[idx]!;
        if (amount === 0 && !lock) {
            seat.pendingBet = 0;
            seat.betLocked = false;
            return { ok: true, allLocked: false };
        }
        if (!Number.isInteger(amount) || amount < MIN_BET || amount > MAX_BET) {
            return { ok: false, error: `Bahis ${MIN_BET}–${MAX_BET} arası olmalı.` };
        }
        if (amount > seat.chips) {
            return { ok: false, error: 'Yetersiz çip.' };
        }
        seat.pendingBet = amount;
        if (lock) seat.betLocked = true;

        const humans = this.seats.filter((s): s is BlackjackSeatState => Boolean(s && !s.isBot && !s.disconnected && s.chips >= MIN_BET));
        const allLocked = humans.length > 0 && humans.every((s) => s.betLocked && s.pendingBet >= MIN_BET);
        return { ok: true, allLocked };
    }

    public dealRound(now = Date.now()): { ok: boolean; settledImmediately?: boolean } {
        const bettors = this.seats.filter(
            (s): s is BlackjackSeatState => Boolean(s && s.pendingBet >= MIN_BET && s.chips >= s.pendingBet),
        );
        if (bettors.length === 0) {
            this.resetToWaiting();
            return { ok: false };
        }

        this.roundNumber++;
        this.phase = 'playing';
        this.dealerHoleHidden = true;

        for (const s of this.seats) {
            if (!s) continue;
            s.hands = [];
            if (s.pendingBet >= MIN_BET && s.chips >= s.pendingBet) {
                const bet = s.pendingBet;
                s.chips -= bet;
                s.hands = [makeHand([this.draw(), this.draw()], bet, false)];
            }
        }

        this.dealerCards = [this.draw(), this.draw()];
        const dealerEval = evaluateBjHand(this.dealerCards);
        const dealerBJ = dealerEval.value === 21;

        if (dealerBJ) {
            this.settleRound(now);
            return { ok: true, settledImmediately: true };
        }

        this.actingSeat = -1;
        this.actingHandIndex = 0;
        this.advanceToNextHand(now);
        return { ok: true, settledImmediately: (this.phase as BlackjackPhase) === 'settlement' };
    }

    public getLegalActions(seatIndex: number, handIndex: number): BlackjackLegalActions | null {
        if (this.phase !== 'playing' || this.actingSeat !== seatIndex || this.actingHandIndex !== handIndex) {
            return null;
        }
        const seat = this.seats[seatIndex];
        const hand = seat?.hands[handIndex];
        if (!seat || !hand || hand.stood || hand.busted || hand.isBlackjack || hand.value >= 21) return null;

        const canDouble = hand.cards.length === 2 && seat.chips >= hand.bet;
        const canSplit =
            hand.cards.length === 2 &&
            seat.hands.length === 1 &&
            seat.chips >= hand.bet &&
            cardPointValue(hand.cards[0]) === cardPointValue(hand.cards[1]);

        return {
            canHit: true,
            canStand: true,
            canDouble,
            canSplit,
        };
    }

    public applyAction(
        seatIndex: number,
        action: BlackjackActionType,
        now = Date.now(),
    ): { ok: boolean; error?: string; roundSettled?: boolean } {
        if (this.phase !== 'playing' || this.actingSeat !== seatIndex) {
            return { ok: false, error: 'Sıra sizde değil.' };
        }
        const seat = this.seats[seatIndex];
        const hand = seat?.hands[this.actingHandIndex];
        if (!seat || !hand) return { ok: false, error: 'Aktif el yok.' };

        const legal = this.getLegalActions(seatIndex, this.actingHandIndex);
        if (!legal) return { ok: false, error: 'Bu el için hamle yapılamaz.' };

        if (action === 'hit') {
            hand.cards.push(this.draw());
            const ev = evaluateBjHand(hand.cards);
            hand.value = ev.value;
            hand.isSoft = ev.isSoft;
            if (hand.value > 21) {
                hand.busted = true;
                hand.stood = true;
                this.advanceToNextHand(now);
            } else if (hand.value === 21) {
                hand.stood = true;
                this.advanceToNextHand(now);
            } else {
                this.phaseDeadline = now + 20000;
            }
        } else if (action === 'stand') {
            hand.stood = true;
            this.advanceToNextHand(now);
        } else if (action === 'double') {
            if (!legal.canDouble) return { ok: false, error: 'Double yapılamaz.' };
            seat.chips -= hand.bet;
            hand.bet *= 2;
            hand.doubled = true;
            hand.cards.push(this.draw());
            const ev = evaluateBjHand(hand.cards);
            hand.value = ev.value;
            hand.isSoft = ev.isSoft;
            hand.busted = hand.value > 21;
            hand.stood = true;
            this.advanceToNextHand(now);
        } else if (action === 'split') {
            if (!legal.canSplit) return { ok: false, error: 'Split yapılamaz.' };
            seat.chips -= hand.bet;
            const c0 = hand.cards[0];
            const c1 = hand.cards[1];
            seat.hands = [
                makeHand([c0, this.draw()], hand.bet, true),
                makeHand([c1, this.draw()], hand.bet, true),
            ];
            if (seat.hands[0].value >= 21) {
                seat.hands[0].stood = true;
                this.advanceToNextHand(now);
            } else {
                this.phaseDeadline = now + 20000;
            }
        } else {
            return { ok: false, error: 'Geçersiz hamle.' };
        }

        return { ok: true, roundSettled: (this.phase as BlackjackPhase) === 'settlement' };
    }

    public decideBotAction(): BlackjackActionType {
        if (this.actingSeat === null) return 'stand';
        const seat = this.seats[this.actingSeat];
        const hand = seat?.hands[this.actingHandIndex];
        if (!hand) return 'stand';
        return hand.value < 17 ? 'hit' : 'stand';
    }

    public handleTurnTimeout(now = Date.now()): void {
        if (this.phase !== 'playing' || this.actingSeat === null) return;
        this.applyAction(this.actingSeat, 'stand', now);
    }

    private advanceToNextHand(now = Date.now()): void {
        const startSeat = this.actingSeat === null || this.actingSeat < 0 ? 0 : this.actingSeat;
        for (let s = startSeat; s < MAX_SEATS; s++) {
            const seat = this.seats[s];
            if (!seat) continue;
            const startH = s === this.actingSeat ? this.actingHandIndex + 1 : 0;
            for (let h = startH; h < seat.hands.length; h++) {
                const hand = seat.hands[h];
                if (!hand.stood && !hand.busted && !hand.isBlackjack && hand.value < 21) {
                    this.actingSeat = s;
                    this.actingHandIndex = h;
                    this.phaseDeadline = now + 20000;
                    return;
                }
            }
        }
        this.settleRound(now);
    }

    private settleRound(now = Date.now()): void {
        this.phase = 'settlement';
        this.actingSeat = null;
        this.actingHandIndex = 0;
        this.dealerHoleHidden = false;
        this.phaseDeadline = now + 4500;

        // En az bir patlamamış / BJ olmayan el varsa kasa 17'ye kadar çeker (S17)
        const anyAlive = this.seats.some((s) =>
            s?.hands.some((h) => !h.busted),
        );
        const dealerInitBJ = evaluateBjHand(this.dealerCards).value === 21 && this.dealerCards.length === 2;
        if (anyAlive && !dealerInitBJ) {
            while (evaluateBjHand(this.dealerCards).value < 17) {
                this.dealerCards.push(this.draw());
            }
        }

        const dealerValue = evaluateBjHand(this.dealerCards).value;
        const dealerBust = dealerValue > 21;

        for (const s of this.seats) {
            if (!s) continue;
            for (const h of s.hands) {
                if (h.busted) {
                    h.outcome = 'bust';
                    h.payoutDelta = -h.bet;
                } else if (h.isBlackjack && dealerInitBJ) {
                    s.chips += h.bet;
                    h.outcome = 'push';
                    h.payoutDelta = 0;
                } else if (h.isBlackjack) {
                    const win = Math.floor(h.bet * 2.5);
                    s.chips += win;
                    h.outcome = 'blackjack';
                    h.payoutDelta = win - h.bet;
                } else if (dealerInitBJ) {
                    h.outcome = 'lose';
                    h.payoutDelta = -h.bet;
                } else if (dealerBust || h.value > dealerValue) {
                    s.chips += h.bet * 2;
                    h.outcome = 'win';
                    h.payoutDelta = h.bet;
                } else if (h.value === dealerValue) {
                    s.chips += h.bet;
                    h.outcome = 'push';
                    h.payoutDelta = 0;
                } else {
                    h.outcome = 'lose';
                    h.payoutDelta = -h.bet;
                }
            }
        }
    }

    public getSnapshot(forUserId: string | null): BlackjackSnapshot {
        const visibleDealer = this.dealerHoleHidden && this.dealerCards.length >= 2
            ? [this.dealerCards[0], 'BACK']
            : [...this.dealerCards];
        const dealerValue = this.dealerHoleHidden && this.dealerCards.length >= 1
            ? evaluateBjHand([this.dealerCards[0]]).value
            : evaluateBjHand(this.dealerCards).value;

        const mySeatIndex = forUserId ? this.findSeatIndex(forUserId) : -1;
        const legalActions =
            mySeatIndex >= 0 && this.actingSeat === mySeatIndex
                ? this.getLegalActions(mySeatIndex, this.actingHandIndex)
                : null;

        const publicState: BlackjackPublicState = {
            roomId: this.roomId,
            roundNumber: this.roundNumber,
            phase: this.phase,
            hostUserId: this.hostUserId,
            minBet: MIN_BET,
            maxBet: MAX_BET,
            startingChips: STARTING_CHIPS,
            phaseDeadline: this.phaseDeadline,
            dealerCards: visibleDealer,
            dealerHoleHidden: this.dealerHoleHidden,
            dealerValue,
            actingSeat: this.actingSeat,
            actingHandIndex: this.actingHandIndex,
            seats: this.seats.map((s) => (s ? { ...s, hands: s.hands.map((h) => ({ ...h, cards: [...h.cards] })) } : null)),
            shoeRemaining: this.shoe.length,
        };

        return {
            publicState,
            mySeatIndex: mySeatIndex >= 0 ? mySeatIndex : null,
            legalActions,
        };
    }
}
