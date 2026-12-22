export type BlackjackPhase = 'waiting' | 'betting' | 'playing' | 'settlement';

export type BlackjackActionType = 'hit' | 'stand' | 'double' | 'split';

export type BlackjackOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | null;

export type BlackjackSideBetKind = 'perfectPairs' | 'twentyOnePlusThree';

export interface BlackjackSideBets {
    perfectPairs: number;
    twentyOnePlusThree: number;
}

export interface BlackjackSideBetResult {
    kind: BlackjackSideBetKind;
    amount: number;
    label: string | null;
    multiplier: number;
    payout: number;
}

export interface BlackjackHandState {
    cards: string[];
    bet: number;
    value: number;
    isSoft: boolean;
    isBlackjack: boolean;
    isSplit: boolean;
    doubled: boolean;
    stood: boolean;
    busted: boolean;
    outcome: BlackjackOutcome;
    payoutDelta: number;
}

export interface BlackjackSeatState {
    seatIndex: number;
    userId: string;
    displayName: string;
    isBot: boolean;
    chips: number;
    pendingBet: number;
    pendingSideBets: BlackjackSideBets;
    sideBetResults: BlackjackSideBetResult[];
    betLocked: boolean;
    disconnected: boolean;
    hands: BlackjackHandState[];
}

export interface BlackjackLegalActions {
    canHit: boolean;
    canStand: boolean;
    canDouble: boolean;
    canSplit: boolean;
}

export interface BlackjackPublicState {
    roomId: string;
    roundNumber: number;
    phase: BlackjackPhase;
    hostUserId: string | null;
    minBet: number;
    maxBet: number;
    sideBetMin: number;
    sideBetMax: number;
    startingChips: number;
    phaseDeadline: number | null;
    dealerCards: string[];
    dealerHoleHidden: boolean;
    dealerValue: number;
    actingSeat: number | null;
    actingHandIndex: number;
    seats: (BlackjackSeatState | null)[];
    shoeRemaining: number;
}

export interface BlackjackSnapshot {
    publicState: BlackjackPublicState;
    mySeatIndex: number | null;
    legalActions: BlackjackLegalActions | null;
}
