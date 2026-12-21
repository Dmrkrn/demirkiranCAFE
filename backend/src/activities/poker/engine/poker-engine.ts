import { randomInt } from 'crypto';
import { Hand, SolvedHand } from 'pokersolver';
import {
    DEFAULT_POKER_SETTINGS,
    LegalActions,
    PokerActionType,
    PokerClientSnapshot,
    PokerInternalSeat,
    PokerPhase,
    PokerPublicState,
    PokerSettings,
    SidePot,
    WinnerSummary,
} from '../types';
import { calculateSidePots, distributePots } from './side-pot';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const SUITS = ['s', 'h', 'd', 'c'];
const MAX_SEATS = 9;
const BOT_NAMES = ['Bot Atlas', 'Bot Vega', 'Bot Nova', 'Bot Kira', 'Bot Rex', 'Bot Luna', 'Bot Milo', 'Bot Zara'];

export function createStandardDeck(): string[] {
    const deck: string[] = [];
    for (const rank of RANKS) {
        for (const suit of SUITS) {
            deck.push(`${rank}${suit}`);
        }
    }
    return deck;
}

export function cryptoShuffle<T>(items: T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }
    return arr;
}

export interface ActionResult {
    ok: boolean;
    error?: string;
    handEnded?: boolean;
    phaseChanged?: boolean;
}

export class PokerEngine {
    public readonly roomId: string;
    private settings: PokerSettings;
    private seats: (PokerInternalSeat | null)[] = Array(MAX_SEATS).fill(null);
    private hostUserId: string | null = null;
    private externalHostUserId: string | null = null;
    private gameStarted = false;
    private handNumber = 0;
    private phase: PokerPhase = 'waiting';
    private deck: string[] = [];
    private communityCards: string[] = [];
    private dealerSeat: number | null = null;
    private sbSeat: number | null = null;
    private bbSeat: number | null = null;
    private actingSeat: number | null = null;
    private turnDeadline: number | null = null;
    private currentBet = 0;
    private minRaise = DEFAULT_POKER_SETTINGS.bigBlind;
    private actedThisStreet: Set<number> = new Set();
    private winners: WinnerSummary[] = [];
    private winningCards: string[] = [];
    private isUncontested = false;
    private canShowCardsSeat: number | null = null;
    private lastHandEndedAt: number | null = null;
    private nextHandAt: number | null = null;
    private botCounter = 0;
    private readonly shuffleFn: (cards: string[]) => string[];

    constructor(
        roomId: string,
        settings?: Partial<PokerSettings>,
        shuffleFn?: (cards: string[]) => string[],
    ) {
        this.roomId = roomId;
        this.settings = { ...DEFAULT_POKER_SETTINGS, ...(settings || {}) };
        this.minRaise = this.settings.bigBlind;
        this.shuffleFn = shuffleFn || cryptoShuffle;
    }

    public getPhase(): PokerPhase {
        return this.phase;
    }

    public getSettings(): PokerSettings {
        return { ...this.settings };
    }

    public getActingSeat(): number | null {
        return this.actingSeat;
    }

    public getHostUserId(): string | null {
        return this.externalHostUserId || this.hostUserId;
    }

    public setExternalHost(userId: string | null): void {
        this.externalHostUserId = userId;
    }

    public isGameStarted(): boolean {
        return this.gameStarted;
    }

    public setGameStarted(started: boolean): void {
        this.gameStarted = started;
    }

    public getSeat(seatIndex: number): PokerInternalSeat | null {
        if (seatIndex < 0 || seatIndex >= MAX_SEATS) return null;
        return this.seats[seatIndex];
    }

    public getSeats(): (PokerInternalSeat | null)[] {
        return this.seats;
    }

    public getCommunityCards(): string[] {
        return [...this.communityCards];
    }

    public getTotalPot(): number {
        return this.seats.reduce((sum, s) => sum + (s ? s.totalBet : 0), 0);
    }

    public getCurrentBet(): number {
        return this.currentBet;
    }

    public getTurnDeadline(): number | null {
        return this.turnDeadline;
    }

    public setTurnDeadline(deadline: number | null): void {
        this.turnDeadline = deadline;
    }

    public setNextHandAt(timestamp: number | null): void {
        this.nextHandAt = timestamp;
    }

    public findSeatIndexByUserId(userId: string): number {
        return this.seats.findIndex((s) => s !== null && s.userId === userId);
    }

    public getSeatedCount(): number {
        return this.seats.filter((s) => s !== null).length;
    }

    public getHumanSeatedCount(): number {
        return this.seats.filter((s) => s !== null && !s.isBot).length;
    }

    public getConnectedHumanSeatedCount(): number {
        return this.seats.filter((s) => s !== null && !s.isBot && !s.disconnected).length;
    }

    public hasActiveHand(): boolean {
        return this.phase !== 'waiting' && this.phase !== 'showdown';
    }

    public getEligibleSeatsForNextHand(): number[] {
        const result: number[] = [];
        for (let i = 0; i < MAX_SEATS; i++) {
            const s = this.seats[i];
            if (s && !s.sittingOut && !s.disconnected && s.chips > 0) {
                result.push(i);
            }
        }
        return result;
    }

    public canStartHand(): boolean {
        return (
            this.gameStarted &&
            (this.phase === 'waiting' || this.phase === 'showdown') &&
            this.getEligibleSeatsForNextHand().length >= 2
        );
    }

    private ensureHost(): void {
        if (this.hostUserId) {
            const hostIdx = this.findSeatIndexByUserId(this.hostUserId);
            const hostSeat = hostIdx >= 0 ? this.seats[hostIdx] : null;
            if (hostSeat && !hostSeat.isBot && !hostSeat.disconnected) {
                return;
            }
        }
        const nextHuman = this.seats.find((s) => s !== null && !s.isBot && !s.disconnected);
        this.hostUserId = nextHuman ? nextHuman.userId : null;
    }

    public seatPlayer(userId: string, displayName: string, preferredSeatIndex?: number): { ok: boolean; error?: string; seatIndex?: number } {
        const existingIdx = this.findSeatIndexByUserId(userId);
        if (existingIdx >= 0) {
            const existing = this.seats[existingIdx]!;
            existing.displayName = displayName;
            existing.disconnected = false;
            existing.sittingOut = false;
            this.ensureHost();
            return { ok: true, seatIndex: existingIdx };
        }

        let targetIdx = -1;
        if (
            preferredSeatIndex !== undefined &&
            Number.isInteger(preferredSeatIndex) &&
            preferredSeatIndex >= 0 &&
            preferredSeatIndex < MAX_SEATS &&
            this.seats[preferredSeatIndex] === null
        ) {
            targetIdx = preferredSeatIndex;
        } else {
            targetIdx = this.seats.findIndex((s) => s === null);
        }

        if (targetIdx === -1) {
            return { ok: false, error: 'Masa dolu (maksimum 9 oyuncu).' };
        }

        this.seats[targetIdx] = {
            seatIndex: targetIdx,
            userId,
            displayName,
            isBot: false,
            chips: this.settings.startingChips,
            bet: 0,
            totalBet: 0,
            folded: false,
            allIn: false,
            sittingOut: false,
            disconnected: false,
            inHand: false,
            holeCards: null,
            lastAction: null,
            revealedCards: null,
        };

        this.ensureHost();
        return { ok: true, seatIndex: targetIdx };
    }

    public standPlayer(userId: string): { ok: boolean; handEnded?: boolean } {
        const idx = this.findSeatIndexByUserId(userId);
        if (idx < 0) return { ok: false };

        const seat = this.seats[idx]!;
        let handEnded = false;

        if (this.hasActiveHand() && seat.inHand && !seat.folded) {
            seat.folded = true;
            seat.lastAction = 'FOLD';
            if (this.actingSeat === idx) {
                const res = this.advanceAfterAction(idx);
                handEnded = Boolean(res.handEnded);
            } else {
                const remaining = this.getNonFoldedInHandSeats();
                if (remaining.length === 1) {
                    this.resolveUncontested(remaining[0]);
                    handEnded = true;
                }
            }
        }

        this.seats[idx] = null;
        this.ensureHost();

        if (!this.hasActiveHand() && this.getEligibleSeatsForNextHand().length < 2) {
            this.resetToWaitingIfIdle();
        }
        return { ok: true, handEnded };
    }

    public markDisconnected(userId: string): void {
        const idx = this.findSeatIndexByUserId(userId);
        if (idx < 0) return;
        const seat = this.seats[idx]!;
        seat.disconnected = true;
        if (!this.hasActiveHand()) {
            seat.sittingOut = true;
        }
        this.ensureHost();
    }

    public reconnectPlayer(userId: string, displayName?: string): { reconnected: boolean; seatIndex: number | null } {
        const idx = this.findSeatIndexByUserId(userId);
        if (idx < 0) return { reconnected: false, seatIndex: null };
        const seat = this.seats[idx]!;
        seat.disconnected = false;
        seat.sittingOut = false;
        if (displayName) seat.displayName = displayName;
        this.ensureHost();
        return { reconnected: true, seatIndex: idx };
    }

    public addBot(): { ok: boolean; error?: string; seatIndex?: number } {
        const emptyIdx = this.seats.findIndex((s) => s === null);
        if (emptyIdx === -1) {
            return { ok: false, error: 'Boş koltuk yok.' };
        }
        const botName = BOT_NAMES[this.botCounter % BOT_NAMES.length];
        this.botCounter++;
        const userId = `bot-${Date.now()}-${this.botCounter}`;

        this.seats[emptyIdx] = {
            seatIndex: emptyIdx,
            userId,
            displayName: botName,
            isBot: true,
            chips: this.settings.startingChips,
            bet: 0,
            totalBet: 0,
            folded: false,
            allIn: false,
            sittingOut: false,
            disconnected: false,
            inHand: false,
            holeCards: null,
            lastAction: null,
            revealedCards: null,
        };

        return { ok: true, seatIndex: emptyIdx };
    }

    public removeBot(seatIndex?: number): { ok: boolean; handEnded?: boolean } {
        let targetIdx = -1;
        if (seatIndex !== undefined && seatIndex >= 0 && seatIndex < MAX_SEATS && this.seats[seatIndex]?.isBot) {
            targetIdx = seatIndex;
        } else {
            for (let i = MAX_SEATS - 1; i >= 0; i--) {
                if (this.seats[i]?.isBot) {
                    targetIdx = i;
                    break;
                }
            }
        }
        if (targetIdx === -1) return { ok: false };
        return this.standPlayer(this.seats[targetIdx]!.userId);
    }

    public rebuy(userId: string, amount?: number): { ok: boolean; error?: string } {
        const idx = this.findSeatIndexByUserId(userId);
        if (idx < 0) return { ok: false, error: 'Önce masaya oturun.' };
        const seat = this.seats[idx]!;
        if (this.hasActiveHand() && seat.inHand && !seat.folded) {
            return { ok: false, error: 'El bitmeden çip yüklenemez.' };
        }
        const targetChips = amount && Number.isInteger(amount) && amount > 0 ? amount : this.settings.startingChips;
        if (seat.chips >= targetChips) {
            return { ok: false, error: 'Bakiyeniz zaten yeterli.' };
        }
        seat.chips = targetChips;
        seat.sittingOut = false;
        return { ok: true };
    }

    public updateSettings(requesterUserId: string, patch: Partial<PokerSettings>): { ok: boolean; error?: string } {
        const effectiveHost = this.getHostUserId();
        if (effectiveHost && requesterUserId !== effectiveHost) {
            return { ok: false, error: 'Ayarları yalnızca oda sahibi değiştirebilir.' };
        }

        const next: PokerSettings = { ...this.settings };
        if (patch.startingChips !== undefined && Number.isInteger(patch.startingChips) && patch.startingChips >= 500 && patch.startingChips <= 1000000) {
            next.startingChips = patch.startingChips;
        }
        if (patch.smallBlind !== undefined && Number.isInteger(patch.smallBlind) && patch.smallBlind >= 10) {
            next.smallBlind = patch.smallBlind;
        }
        if (patch.bigBlind !== undefined && Number.isInteger(patch.bigBlind) && patch.bigBlind >= next.smallBlind * 2) {
            next.bigBlind = patch.bigBlind;
        } else if (patch.smallBlind !== undefined && next.bigBlind < next.smallBlind * 2) {
            next.bigBlind = next.smallBlind * 2;
        }
        if (patch.turnSeconds !== undefined && [15, 20, 30].includes(patch.turnSeconds)) {
            next.turnSeconds = patch.turnSeconds;
        }

        this.settings = next;
        return { ok: true };
    }

    private resetToWaitingIfIdle(): void {
        this.gameStarted = false;
        this.phase = 'waiting';
        this.actingSeat = null;
        this.turnDeadline = null;
        this.nextHandAt = null;
        this.communityCards = [];
        this.winners = [];
        this.winningCards = [];
        this.isUncontested = false;
        this.canShowCardsSeat = null;
        for (const s of this.seats) {
            if (!s) continue;
            s.bet = 0;
            s.totalBet = 0;
            s.folded = false;
            s.allIn = false;
            s.inHand = false;
            s.holeCards = null;
            s.lastAction = null;
            s.revealedCards = null;
        }
    }

    private getClockwiseFrom(startSeat: number): number[] {
        const order: number[] = [];
        for (let offset = 1; offset <= MAX_SEATS; offset++) {
            order.push((startSeat + offset) % MAX_SEATS);
        }
        return order;
    }

    private nextInList(fromSeat: number, seatList: number[]): number {
        for (let offset = 1; offset <= MAX_SEATS; offset++) {
            const candidate = (fromSeat + offset) % MAX_SEATS;
            if (seatList.includes(candidate)) return candidate;
        }
        return seatList[0];
    }

    private getNonFoldedInHandSeats(): number[] {
        const list: number[] = [];
        for (let i = 0; i < MAX_SEATS; i++) {
            const s = this.seats[i];
            if (s && s.inHand && !s.folded) list.push(i);
        }
        return list;
    }

    private getActionableSeats(): number[] {
        const list: number[] = [];
        for (let i = 0; i < MAX_SEATS; i++) {
            const s = this.seats[i];
            if (s && s.inHand && !s.folded && !s.allIn && s.chips > 0) list.push(i);
        }
        return list;
    }

    private postBlind(seatIndex: number, amount: number, label: 'SB' | 'BB'): number {
        const seat = this.seats[seatIndex]!;
        const posted = Math.min(amount, seat.chips);
        seat.chips -= posted;
        seat.bet += posted;
        seat.totalBet += posted;
        if (seat.chips === 0) {
            seat.allIn = true;
            seat.lastAction = `${label} ALL-IN`;
        } else {
            seat.lastAction = `${label} ${posted.toLocaleString('en-US')}`;
        }
        return posted;
    }

    public startHand(now: number = Date.now()): { ok: boolean; error?: string } {
        const eligible = this.getEligibleSeatsForNextHand();
        if (eligible.length < 2) {
            this.resetToWaitingIfIdle();
            return { ok: false, error: 'En az 2 aktif oyuncu gerekli.' };
        }

        this.handNumber++;
        this.phase = 'preflop';
        this.deck = this.shuffleFn(createStandardDeck());
        this.communityCards = [];
        this.winners = [];
        this.winningCards = [];
        this.isUncontested = false;
        this.canShowCardsSeat = null;
        this.lastHandEndedAt = null;
        this.nextHandAt = null;
        this.actedThisStreet.clear();

        // Koltukları el için sıfırla
        for (let i = 0; i < MAX_SEATS; i++) {
            const s = this.seats[i];
            if (!s) continue;
            s.bet = 0;
            s.totalBet = 0;
            s.folded = false;
            s.allIn = false;
            s.lastAction = null;
            s.revealedCards = null;
            s.holeCards = null;
            s.inHand = eligible.includes(i);
        }

        // Dealer, SB, BB belirle
        if (this.dealerSeat === null || !eligible.includes(this.dealerSeat)) {
            this.dealerSeat = eligible[0];
        } else {
            this.dealerSeat = this.nextInList(this.dealerSeat, eligible);
        }

        if (eligible.length === 2) {
            // Heads-Up kuralı: Dealer = SB, diğer oyuncu = BB
            this.sbSeat = this.dealerSeat;
            this.bbSeat = this.nextInList(this.dealerSeat, eligible);
        } else {
            this.sbSeat = this.nextInList(this.dealerSeat, eligible);
            this.bbSeat = this.nextInList(this.sbSeat, eligible);
        }

        // Kapalı 2 kart dağıt (SB'den başlayarak saat yönünde)
        const dealOrder: number[] = [];
        let cursor = this.sbSeat;
        for (let k = 0; k < eligible.length; k++) {
            dealOrder.push(cursor);
            cursor = this.nextInList(cursor, eligible);
        }
        for (const seatIdx of dealOrder) {
            this.seats[seatIdx]!.holeCards = [this.deck.pop()!, this.deck.pop()!];
        }

        // Blind yatır
        const sbPosted = this.postBlind(this.sbSeat, this.settings.smallBlind, 'SB');
        const bbPosted = this.postBlind(this.bbSeat, this.settings.bigBlind, 'BB');
        this.currentBet = Math.max(sbPosted, bbPosted);
        this.minRaise = this.settings.bigBlind;

        // İlk hamle sırası: Heads-Up'ta preflop SB (dealer) başlar, 3+ kişide BB sonrası başlar
        const firstPreflopSeat = eligible.length === 2 ? this.sbSeat : this.nextInList(this.bbSeat, eligible);
        const actionable = this.getActionableSeats();
        if (actionable.length <= 1) {
            this.runOutBoardToShowdown(now);
            return { ok: true };
        }

        this.actingSeat = actionable.includes(firstPreflopSeat)
            ? firstPreflopSeat
            : this.nextInList(firstPreflopSeat, actionable);
        this.turnDeadline = now + this.settings.turnSeconds * 1000;
        return { ok: true };
    }

    public getLegalActions(seatIndex: number): LegalActions | null {
        if (!this.hasActiveHand() || this.actingSeat !== seatIndex) return null;
        const seat = this.seats[seatIndex];
        if (!seat || !seat.inHand || seat.folded || seat.allIn) return null;

        const callAmount = Math.max(0, Math.min(seat.chips, this.currentBet - seat.bet));
        const maxRaiseTo = seat.bet + seat.chips;
        const canCheck = this.currentBet === seat.bet;
        const canCall = !canCheck && seat.chips > 0;
        const minRaiseTo = Math.min(maxRaiseTo, this.currentBet + this.minRaise);
        const canRaise = seat.chips > callAmount;

        return {
            canFold: true,
            canCheck,
            canCall,
            callAmount,
            canRaise,
            minRaiseTo,
            maxRaiseTo,
        };
    }

    public applyAction(
        seatIndex: number,
        action: PokerActionType,
        raiseToAmount?: number,
        now: number = Date.now(),
    ): ActionResult {
        if (!this.hasActiveHand()) {
            return { ok: false, error: 'Aktif el yok.' };
        }
        if (this.actingSeat !== seatIndex) {
            return { ok: false, error: 'Hamle sırası sizde değil.' };
        }
        const seat = this.seats[seatIndex];
        if (!seat || !seat.inHand || seat.folded || seat.allIn) {
            return { ok: false, error: 'Bu koltuk şu an hamle yapamaz.' };
        }

        const legal = this.getLegalActions(seatIndex)!;

        if (action === 'fold') {
            seat.folded = true;
            seat.lastAction = 'FOLD';
            this.actedThisStreet.add(seatIndex);
        } else if (action === 'check') {
            if (!legal.canCheck) {
                return { ok: false, error: 'Bahis varken check yapılamaz.' };
            }
            seat.lastAction = 'CHECK';
            this.actedThisStreet.add(seatIndex);
        } else if (action === 'call') {
            if (!legal.canCall) {
                return { ok: false, error: 'Görülmesi gereken bir bahis yok.' };
            }
            const pay = legal.callAmount;
            seat.chips -= pay;
            seat.bet += pay;
            seat.totalBet += pay;
            if (seat.chips === 0) {
                seat.allIn = true;
                seat.lastAction = 'ALL-IN';
            } else {
                seat.lastAction = `CALL ${pay.toLocaleString('en-US')}`;
            }
            this.actedThisStreet.add(seatIndex);
        } else if (action === 'raise' || action === 'all-in') {
            if (action === 'all-in') {
                const pay = seat.chips;
                if (pay <= 0) return { ok: false, error: 'Yetersiz çip.' };
                const newBet = seat.bet + pay;
                const raiseDelta = newBet - this.currentBet;
                seat.chips = 0;
                seat.bet = newBet;
                seat.totalBet += pay;
                seat.allIn = true;
                seat.lastAction = 'ALL-IN';

                if (raiseDelta > 0) {
                    if (raiseDelta >= this.minRaise) {
                        this.minRaise = raiseDelta;
                    }
                    this.currentBet = newBet;
                    this.actedThisStreet.clear();
                }
                this.actedThisStreet.add(seatIndex);
            } else {
                if (!legal.canRaise) {
                    return { ok: false, error: 'Artırım için yeterli çip yok.' };
                }
                if (
                    raiseToAmount === undefined ||
                    typeof raiseToAmount !== 'number' ||
                    !Number.isFinite(raiseToAmount) ||
                    !Number.isInteger(raiseToAmount) ||
                    raiseToAmount <= 0
                ) {
                    return { ok: false, error: 'Geçersiz raise tutarı.' };
                }
                if (raiseToAmount > legal.maxRaiseTo) {
                    return { ok: false, error: 'Yetersiz bakiye.' };
                }
                if (raiseToAmount < legal.minRaiseTo && raiseToAmount < legal.maxRaiseTo) {
                    return { ok: false, error: `Minimum raise tutarı ${legal.minRaiseTo.toLocaleString('en-US')}.` };
                }
                const pay = raiseToAmount - seat.bet;
                if (pay <= 0) {
                    return { ok: false, error: 'Raise tutarı mevcut bahisten büyük olmalı.' };
                }
                const raiseDelta = raiseToAmount - this.currentBet;
                seat.chips -= pay;
                seat.bet = raiseToAmount;
                seat.totalBet += pay;
                if (seat.chips === 0) {
                    seat.allIn = true;
                    seat.lastAction = 'ALL-IN';
                } else {
                    seat.lastAction = `RAISE ${raiseToAmount.toLocaleString('en-US')}`;
                }
                if (raiseDelta >= this.minRaise) {
                    this.minRaise = raiseDelta;
                }
                this.currentBet = raiseToAmount;
                this.actedThisStreet.clear();
                this.actedThisStreet.add(seatIndex);
            }
        } else {
            return { ok: false, error: 'Geçersiz hamle.' };
        }

        return this.advanceAfterAction(seatIndex, now);
    }

    public handleTimeout(now: number = Date.now()): ActionResult {
        if (!this.hasActiveHand() || this.actingSeat === null) {
            return { ok: false, error: 'Aktif sıra yok.' };
        }
        const legal = this.getLegalActions(this.actingSeat);
        if (!legal) return { ok: false, error: 'Aktif sıra yok.' };
        return this.applyAction(this.actingSeat, legal.canCheck ? 'check' : 'fold', undefined, now);
    }

    public revealWinnerCards(seatIndex: number): boolean {
        if (this.phase !== 'showdown' || !this.isUncontested || this.canShowCardsSeat !== seatIndex) {
            return false;
        }
        const seat = this.seats[seatIndex];
        if (!seat || !seat.holeCards) return false;
        seat.revealedCards = [...seat.holeCards];
        this.canShowCardsSeat = null;
        return true;
    }

    private advanceAfterAction(lastSeat: number, now: number = Date.now()): ActionResult {
        const remaining = this.getNonFoldedInHandSeats();
        if (remaining.length === 1) {
            this.resolveUncontested(remaining[0], now);
            return { ok: true, handEnded: true, phaseChanged: true };
        }

        const actionable = this.getActionableSeats();
        const allActionableActed = actionable.every(
            (s) => this.actedThisStreet.has(s) && this.seats[s]!.bet === this.currentBet,
        );

        if (allActionableActed || actionable.length === 0) {
            if (actionable.length <= 1) {
                this.runOutBoardToShowdown(now);
                return { ok: true, handEnded: true, phaseChanged: true };
            }
            this.advanceStreet(now);
            return {
                ok: true,
                handEnded: this.phase === 'showdown',
                phaseChanged: true,
            };
        }

        // Sonraki aksiyon bekleyen oyuncu
        const nextSeat = this.nextInList(lastSeat, actionable);
        this.actingSeat = nextSeat;
        this.turnDeadline = now + this.settings.turnSeconds * 1000;
        return { ok: true, handEnded: false, phaseChanged: false };
    }

    private advanceStreet(now: number): void {
        // Bahisleri sıfırla (totalBet korunur)
        for (const s of this.seats) {
            if (!s) continue;
            s.bet = 0;
            if (s.inHand && !s.folded && !s.allIn) {
                s.lastAction = null;
            }
        }
        this.currentBet = 0;
        this.minRaise = this.settings.bigBlind;
        this.actedThisStreet.clear();

        if (this.phase === 'preflop') {
            this.phase = 'flop';
            this.communityCards.push(this.deck.pop()!, this.deck.pop()!, this.deck.pop()!);
        } else if (this.phase === 'flop') {
            this.phase = 'turn';
            this.communityCards.push(this.deck.pop()!);
        } else if (this.phase === 'turn') {
            this.phase = 'river';
            this.communityCards.push(this.deck.pop()!);
        } else if (this.phase === 'river') {
            this.resolveShowdown(now);
            return;
        }

        const actionable = this.getActionableSeats();
        if (actionable.length <= 1) {
            this.runOutBoardToShowdown(now);
            return;
        }

        // Postflop ilk oynayan: dealer butonunun solundaki ilk aktif oyuncu
        // (Heads-Up'ta dealer = SB olduğu için solundaki oyuncu otomatik BB'dir)
        const startSeat = this.dealerSeat !== null ? this.nextInList(this.dealerSeat, actionable) : actionable[0];
        this.actingSeat = startSeat;
        this.turnDeadline = now + this.settings.turnSeconds * 1000;
    }

    private runOutBoardToShowdown(now: number): void {
        for (const s of this.seats) {
            if (s) s.bet = 0;
        }
        while (this.communityCards.length < 5 && this.deck.length > 0) {
            this.communityCards.push(this.deck.pop()!);
        }
        this.resolveShowdown(now);
    }

    private resolveUncontested(winnerSeat: number, now: number = Date.now()): void {
        const totalPot = this.getTotalPot();
        const seat = this.seats[winnerSeat]!;
        seat.chips += totalPot;
        seat.bet = 0;

        this.phase = 'showdown';
        this.actingSeat = null;
        this.turnDeadline = null;
        this.isUncontested = true;
        this.canShowCardsSeat = seat.isBot ? null : winnerSeat;
        this.winningCards = [];
        this.winners = [
            {
                seatIndex: winnerSeat,
                userId: seat.userId,
                displayName: seat.displayName,
                amount: totalPot,
                handName: 'Kazandı',
                handDescr: 'Herkes çekildi',
                winningCards: [],
            },
        ];
        this.lastHandEndedAt = now;
    }

    private resolveShowdown(now: number = Date.now()): void {
        this.phase = 'showdown';
        this.actingSeat = null;
        this.turnDeadline = null;
        this.isUncontested = false;
        this.canShowCardsSeat = null;

        const nonFoldedSeats = this.getNonFoldedInHandSeats();
        const solvedBySeat = new Map<number, SolvedHand>();

        for (const seatIdx of nonFoldedSeats) {
            const seat = this.seats[seatIdx]!;
            if (seat.holeCards) {
                seat.revealedCards = [...seat.holeCards];
                solvedBySeat.set(seatIdx, Hand.solve([...seat.holeCards, ...this.communityCards]));
            }
        }

        const contributions = this.seats
            .filter((s): s is PokerInternalSeat => s !== null && s.totalBet > 0)
            .map((s) => ({
                seatIndex: s.seatIndex,
                totalBet: s.totalBet,
                folded: s.folded,
            }));

        const pots = calculateSidePots(contributions);
        const clockwiseFromLeft = this.getClockwiseFrom(this.dealerSeat ?? 0);
        const { payouts, potWinners } = distributePots(pots, solvedBySeat, clockwiseFromLeft);

        const winCardSet = new Set<string>();
        const handInfoBySeat = new Map<number, { handName: string; handDescr: string; winningCards: string[] }>();

        for (const pw of potWinners) {
            for (const c of pw.winningCards) winCardSet.add(c);
            for (const seatIdx of pw.winnerSeats) {
                if (!handInfoBySeat.has(seatIdx)) {
                    handInfoBySeat.set(seatIdx, {
                        handName: pw.handName,
                        handDescr: pw.handDescr,
                        winningCards: pw.winningCards,
                    });
                }
            }
        }

        const summaries: WinnerSummary[] = [];
        for (const [seatIdx, amount] of payouts.entries()) {
            const seat = this.seats[seatIdx]!;
            seat.chips += amount;
            const info = handInfoBySeat.get(seatIdx);
            summaries.push({
                seatIndex: seatIdx,
                userId: seat.userId,
                displayName: seat.displayName,
                amount,
                handName: info?.handName || 'Kazandı',
                handDescr: info?.handDescr || '',
                winningCards: info?.winningCards || [],
            });
        }

        this.winners = summaries.sort((a, b) => b.amount - a.amount);
        this.winningCards = Array.from(winCardSet);
        this.lastHandEndedAt = now;
    }

    public evaluateHandStrength(holeCards: string[] | null, communityCards: string[]): string | null {
        if (!holeCards || holeCards.length < 2) return null;
        if (communityCards.length >= 3) {
            try {
                return Hand.solve([...holeCards, ...communityCards]).name;
            } catch {
                return null;
            }
        }
        const r1 = holeCards[0][0];
        const r2 = holeCards[1][0];
        if (r1 === r2) return 'Pair';
        const i1 = RANKS.indexOf(r1);
        const i2 = RANKS.indexOf(r2);
        const high = i1 >= i2 ? r1 : r2;
        return `${high}-High`;
    }

    public getSidePots(): SidePot[] {
        const contributions = this.seats
            .filter((s): s is PokerInternalSeat => s !== null && s.totalBet > 0)
            .map((s) => ({
                seatIndex: s.seatIndex,
                totalBet: s.totalBet,
                folded: s.folded,
            }));
        return calculateSidePots(contributions);
    }

    public getPublicState(): PokerPublicState {
        return {
            roomId: this.roomId,
            handNumber: this.handNumber,
            phase: this.phase,
            settings: { ...this.settings },
            hostUserId: this.getHostUserId(),
            gameStarted: this.gameStarted,
            dealerSeat: this.dealerSeat,
            sbSeat: this.sbSeat,
            bbSeat: this.bbSeat,
            actingSeat: this.actingSeat,
            turnDeadline: this.turnDeadline,
            turnDurationMs: this.settings.turnSeconds * 1000,
            pot: this.getTotalPot(),
            currentBet: this.currentBet,
            minRaise: this.minRaise,
            sidePots: this.getSidePots(),
            communityCards: [...this.communityCards],
            seats: this.seats.map((s) => {
                if (!s) return null;
                return {
                    seatIndex: s.seatIndex,
                    userId: s.userId,
                    displayName: s.displayName,
                    isBot: s.isBot,
                    chips: s.chips,
                    bet: s.bet,
                    totalBet: s.totalBet,
                    folded: s.folded,
                    allIn: s.allIn,
                    sittingOut: s.sittingOut,
                    disconnected: s.disconnected,
                    inHand: s.inHand,
                    hasCards: Boolean(s.holeCards && s.holeCards.length === 2),
                    lastAction: s.lastAction,
                    // Kapalı kartlar sadece showdown veya gönüllü Show Cards sonrası görünür
                    revealedCards: s.revealedCards ? [...s.revealedCards] : null,
                };
            }),
            winners: this.winners.map((w) => ({ ...w, winningCards: [...w.winningCards] })),
            winningCards: [...this.winningCards],
            isUncontested: this.isUncontested,
            canShowCardsSeat: this.canShowCardsSeat,
            lastHandEndedAt: this.lastHandEndedAt,
            nextHandAt: this.nextHandAt,
        };
    }

    public getClientSnapshot(forUserId: string | null): PokerClientSnapshot {
        const mySeatIndex = forUserId ? this.findSeatIndexByUserId(forUserId) : -1;
        const mySeat = mySeatIndex >= 0 ? this.seats[mySeatIndex] : null;
        const myHoleCards = mySeat && mySeat.holeCards ? [...mySeat.holeCards] : null;
        const legalActions =
            mySeatIndex >= 0 && this.hasActiveHand() && this.actingSeat === mySeatIndex
                ? this.getLegalActions(mySeatIndex)
                : null;

        return {
            publicState: this.getPublicState(),
            privateState: {
                mySeatIndex: mySeatIndex >= 0 ? mySeatIndex : null,
                myHoleCards,
                myHandStrength: myHoleCards ? this.evaluateHandStrength(myHoleCards, this.communityCards) : null,
                legalActions,
            },
        };
    }
}
