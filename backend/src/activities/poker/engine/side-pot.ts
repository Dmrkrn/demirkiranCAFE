import { Hand, SolvedHand } from 'pokersolver';
import { SidePot } from '../types';

export interface Contribution {
    seatIndex: number;
    totalBet: number;
    folded: boolean;
}

export interface PotDistributionResult {
    payouts: Map<number, number>;
    potWinners: Array<{
        potAmount: number;
        winnerSeats: number[];
        handName: string;
        handDescr: string;
        winningCards: string[];
    }>;
}

export function solvedCardsToStrings(hand: SolvedHand): string[] {
    return (hand.cards || []).map((c) => `${c.value}${c.suit}`);
}

/**
 * Her oyuncunun el boyunca koyduğu toplam bahse göre ana pot ve yan potları (side-pot) hesaplar.
 * Aynı uygun oyuncu kümesine sahip ardışık katmanları birleştirir.
 */
export function calculateSidePots(contributions: Contribution[]): SidePot[] {
    const activeContribs = contributions.filter((c) => c.totalBet > 0);
    if (activeContribs.length === 0) return [];

    const thresholds = Array.from(new Set(activeContribs.map((c) => c.totalBet))).sort((a, b) => a - b);
    const pots: SidePot[] = [];
    let prev = 0;

    for (const threshold of thresholds) {
        const delta = threshold - prev;
        if (delta <= 0) continue;

        let sliceAmount = 0;
        const eligible: number[] = [];

        for (const c of activeContribs) {
            if (c.totalBet >= threshold) {
                sliceAmount += delta;
                if (!c.folded) {
                    eligible.push(c.seatIndex);
                }
            }
        }

        prev = threshold;
        if (sliceAmount <= 0) continue;

        const sortedEligible = eligible.sort((a, b) => a - b);
        const lastPot = pots[pots.length - 1];
        if (
            lastPot &&
            lastPot.eligibleSeatIndices.length === sortedEligible.length &&
            lastPot.eligibleSeatIndices.every((s, idx) => s === sortedEligible[idx])
        ) {
            lastPot.amount += sliceAmount;
        } else {
            pots.push({
                amount: sliceAmount,
                eligibleSeatIndices: sortedEligible,
            });
        }
    }

    return pots;
}

/**
 * Potları pokersolver ile dağıtır; split-pot ve odd-chip (artan çip) kuralını uygular.
 * Odd chip, dealer butonunun solundan başlayarak saat yönünde ilk kazanan oyuncuya verilir.
 */
export function distributePots(
    pots: SidePot[],
    solvedBySeat: Map<number, SolvedHand>,
    clockwiseSeatsFromLeftOfDealer: number[],
): PotDistributionResult {
    const payouts = new Map<number, number>();
    const potWinners: PotDistributionResult['potWinners'] = [];

    const addPayout = (seatIndex: number, amount: number) => {
        if (amount <= 0) return;
        payouts.set(seatIndex, (payouts.get(seatIndex) || 0) + amount);
    };

    for (const pot of pots) {
        if (pot.amount <= 0) continue;

        const eligibleWithHands = pot.eligibleSeatIndices.filter((s) => solvedBySeat.has(s));

        if (eligibleWithHands.length === 0) {
            // Güvenlik fallback'i: tüm katılımcılar fold etmişse ilk uygun koltuk
            const fallbackSeat = pot.eligibleSeatIndices[0] ?? clockwiseSeatsFromLeftOfDealer[0];
            if (fallbackSeat !== undefined) {
                addPayout(fallbackSeat, pot.amount);
            }
            continue;
        }

        if (eligibleWithHands.length === 1) {
            const seat = eligibleWithHands[0];
            const hand = solvedBySeat.get(seat)!;
            addPayout(seat, pot.amount);
            potWinners.push({
                potAmount: pot.amount,
                winnerSeats: [seat],
                handName: hand.name,
                handDescr: hand.descr,
                winningCards: solvedCardsToStrings(hand),
            });
            continue;
        }

        const seatHandPairs = eligibleWithHands.map((seat) => ({
            seat,
            hand: solvedBySeat.get(seat)!,
        }));
        const winningHands = Hand.winners(seatHandPairs.map((p) => p.hand));
        const winningHandSet = new Set(winningHands);

        const winnerSeats = seatHandPairs
            .filter((p) => winningHandSet.has(p.hand))
            .map((p) => p.seat);

        // Dealer'ın solundan saat yönünde sırala (odd chip kuralı)
        const orderedWinners = clockwiseSeatsFromLeftOfDealer.filter((s) => winnerSeats.includes(s));
        const finalOrder = orderedWinners.length === winnerSeats.length ? orderedWinners : winnerSeats;

        const share = Math.floor(pot.amount / finalOrder.length);
        let remainder = pot.amount - share * finalOrder.length;

        for (const seat of finalOrder) {
            const bonus = remainder > 0 ? 1 : 0;
            if (remainder > 0) remainder--;
            addPayout(seat, share + bonus);
        }

        const refHand = winningHands[0];
        potWinners.push({
            potAmount: pot.amount,
            winnerSeats: finalOrder,
            handName: refHand.name,
            handDescr: refHand.descr,
            winningCards: solvedCardsToStrings(refHand),
        });
    }

    return { payouts, potWinners };
}
