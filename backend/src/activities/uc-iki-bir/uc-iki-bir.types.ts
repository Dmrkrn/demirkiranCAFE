export type UcIkiBirPhase =
    | 'lobby'
    | 'countdown'
    | 'speak_teams'
    | 'guessing'
    | 'voting'
    | 'round_paused'
    | 'match_over';

export interface ClubInfo {
    qid: string;
    name: string;
    shortName: string;
    country: string;
    colors: [string, string];
    aliases: string[];
}

export interface CommonPlayer {
    qid: string;
    name: string;
    aliases: string[];
}

export interface FeedEntry {
    id: string;
    userId: string;
    displayName: string;
    text: string;
    kind: 'team' | 'guess_ok' | 'guess_bad' | 'system';
    detail?: string;
    at: number;
}

export interface UcIkiBirSeat {
    seatIndex: 0 | 1;
    userId: string;
    displayName: string;
    score: number;
    disconnected: boolean;
    spokenClub: ClubInfo | null;
    clubSpokenAtOffsetMs: number | null;
    lastRejectedGuess: string | null;
    isTranscribing: boolean;
}

export interface ObjectionVoteState {
    proposedByUserId: string;
    proposedByName: string;
    playerName: string;
    club0Name: string;
    club1Name: string;
    approvals: string[];
    rejections: string[];
}

export interface RoundBanner {
    kind: 'point' | 'fault' | 'no_common' | 'timeout' | 'vote_rejected';
    title: string;
    subtitle?: string;
    sampleAnswers?: string[];
}

export interface UcIkiBirSnapshot {
    roomId: string;
    phase: UcIkiBirPhase;
    hostUserId: string | null;
    targetScore: 3 | 5 | 7;
    guessSeconds: number;
    groqConfigured: boolean;
    phaseDeadline: number | null;
    roundNumber: number;
    seats: [UcIkiBirSeat | null, UcIkiBirSeat | null];
    commonCount: number | null;
    usedPlayers: string[];
    feed: FeedEntry[];
    banner: RoundBanner | null;
    vote:
        | (Omit<ObjectionVoteState, 'approvals' | 'rejections'> & {
              approvals: number;
              rejections: number;
              myVote: 'approve' | 'reject' | null;
          })
        | null;
    winnerUserId: string | null;
}
