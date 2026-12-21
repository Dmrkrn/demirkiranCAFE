declare module 'pokersolver' {
    export interface SolvedCard {
        value: string;
        suit: string;
        rank: number;
    }

    export interface SolvedHand {
        name: string;
        descr: string;
        rank: number;
        cards: SolvedCard[];
    }

    export class Hand {
        static solve(cards: string[], game?: string): SolvedHand;
        static winners(hands: SolvedHand[]): SolvedHand[];
    }
}
