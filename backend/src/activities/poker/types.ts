export type PokerPhase = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export type PokerActionType = 'fold' | 'check' | 'call' | 'raise' | 'all-in';

export interface PokerSettings {
    startingChips: number;
    smallBlind: number;
    bigBlind: number;
    turnSeconds: number;
}

export const DEFAULT_POKER_SETTINGS: PokerSettings = {
    startingChips: 10000,
    smallBlind: 50,
    bigBlind: 100,
    turnSeconds: 20,
};

export interface SidePot {
    amount: number;
    eligibleSeatIndices: number[];
}

export interface WinnerSummary {
    seatIndex: number;
    userId: string;
    displayName: string;
    amount: number;
    handName: string;
    handDescr: string;
    winningCards: string[];
}

export interface SeatPublicState {
    seatIndex: number;
    userId: string;
    displayName: string;
    isBot: boolean;
    chips: number;
    bet: number;
    totalBet: number;
    folded: boolean;
    allIn: boolean;
    sittingOut: boolean;
    disconnected: boolean;
    inHand: boolean;
    hasCards: boolean;
    lastAction: string | null;
    revealedCards: string[] | null;
}

export interface LegalActions {
    canFold: boolean;
    canCheck: boolean;
    canCall: boolean;
    callAmount: number;
    canRaise: boolean;
    minRaiseTo: number;
    maxRaiseTo: number;
}

export interface PokerPublicState {
    roomId: string;
    handNumber: number;
    phase: PokerPhase;
    settings: PokerSettings;
    hostUserId: string | null;
    gameStarted: boolean;
    dealerSeat: number | null;
    sbSeat: number | null;
    bbSeat: number | null;
    actingSeat: number | null;
    turnDeadline: number | null;
    turnDurationMs: number;
    pot: number;
    currentBet: number;
    minRaise: number;
    sidePots: SidePot[];
    communityCards: string[];
    seats: (SeatPublicState | null)[];
    winners: WinnerSummary[];
    winningCards: string[];
    isUncontested: boolean;
    canShowCardsSeat: number | null;
    lastHandEndedAt: number | null;
    nextHandAt: number | null;
}

export interface PokerPrivateState {
    mySeatIndex: number | null;
    myHoleCards: string[] | null;
    myHandStrength: string | null;
    legalActions: LegalActions | null;
}

export interface PokerClientSnapshot {
    publicState: PokerPublicState;
    privateState: PokerPrivateState;
}

export interface PokerInternalSeat {
    seatIndex: number;
    userId: string;
    displayName: string;
    isBot: boolean;
    chips: number;
    bet: number;
    totalBet: number;
    folded: boolean;
    allIn: boolean;
    sittingOut: boolean;
    disconnected: boolean;
    inHand: boolean;
    holeCards: string[] | null;
    lastAction: string | null;
    revealedCards: string[] | null;
}
