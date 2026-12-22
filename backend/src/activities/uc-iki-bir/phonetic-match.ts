import { ClubInfo, CommonPlayer } from './uc-iki-bir.types';

const TR_CHAR_MAP: Record<string, string> = {
    ı: 'i',
    İ: 'i',
    I: 'i',
    ş: 's',
    Ş: 's',
    ç: 'c',
    Ç: 'c',
    ğ: 'g',
    Ğ: 'g',
    ü: 'u',
    Ü: 'u',
    ö: 'o',
    Ö: 'o',
};

export function foldAscii(input: string): string {
    if (!input) return '';
    let out = '';
    for (const ch of input) {
        out += TR_CHAR_MAP[ch] ?? ch;
    }
    return out
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function phoneticKey(input: string): string {
    let s = foldAscii((input || '').replace(/[çÇ]/g, 'tch')).replace(/\s+/g, '');
    if (!s) return '';
    s = s
        .replace(/sch|sh|sz|sj/g, 's')
        .replace(/tch|ch/g, '@')
        .replace(/kh/g, 'h')
        .replace(/ph/g, 'f')
        .replace(/qu|kw/g, 'k')
        .replace(/ku(?=[aeo])/g, 'k')
        .replace(/w/g, 'v')
        .replace(/ij|ei|ey|ay|ai/g, 'ay')
        .replace(/ou|oo/g, 'u')
        .replace(/au/g, 'o')
        .replace(/ea|ee/g, 'i')
        .replace(/c(?=[eiy])/g, 's')
        .replace(/c/g, 'k')
        .replace(/@/g, 'c')
        .replace(/x/g, 'ks')
        .replace(/j/g, 'y')
        .replace(/z/g, 's')
        .replace(/(.)\1+/g, '$1');
    return s;
}

export function levenshteinSimilarity(a: string, b: string): number {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    if (a === b) return 1;
    const lenA = a.length;
    const lenB = b.length;
    const dp: number[] = Array(lenB + 1).fill(0);
    for (let j = 0; j <= lenB; j++) dp[j] = j;
    for (let i = 1; i <= lenA; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= lenB; j++) {
            const temp = dp[j];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
            prev = temp;
        }
    }
    return 1 - dp[lenB] / Math.max(lenA, lenB);
}

const CLUB_FILLERS = new Set(['takim', 'takimi', 'futbol', 'kulubu', 'kulup', 'fc', 'sc', 'fk', 'as', 'ac', 'cf', 'bc', 'jk', 'sk', 'a', 's', 'dedim', 'diyorum']);

function cleanClubTranscript(raw: string): string {
    const folded = foldAscii(raw);
    const parts = folded.split(' ').filter((t) => t && !CLUB_FILLERS.has(t));
    return parts.join(' ').trim() || folded;
}

export function matchClubFromTranscript(raw: string, catalog: ClubInfo[]): ClubInfo | null {
    const cleaned = cleanClubTranscript(raw);
    if (cleaned.length < 2) return null;
    const compact = cleaned.replace(/\s+/g, '');
    const phon = phoneticKey(cleaned);
    const tokens = cleaned.split(' ').filter((t) => t.length >= 2);

    let bestClub: ClubInfo | null = null;
    let bestScore = 0;

    for (const club of catalog) {
        const candidates = [club.name, club.shortName, ...club.aliases];
        for (const cand of candidates) {
            const cFold = foldAscii(cand);
            if (!cFold) continue;
            const cCompact = cFold.replace(/\s+/g, '');
            const cPhon = phoneticKey(cand);

            let score = 0;
            if (cleaned === cFold || compact === cCompact) {
                score = 1.0;
            } else if (cFold.length >= 4 && cleaned.includes(cFold)) {
                score = 0.94;
            } else if (tokens.length === 1 && tokens[0].length >= 4 && cFold.split(' ').includes(tokens[0])) {
                // Only match if distinctive (avoid bare "real" / "city" / "united" collisions handled by aliases)
                score = 0.84;
            } else {
                const lev = levenshteinSimilarity(compact, cCompact);
                const pLev = levenshteinSimilarity(phon, cPhon);
                if (lev >= 0.78) score = Math.max(score, lev);
                if (pLev >= 0.80) score = Math.max(score, pLev * 0.96);
            }

            if (score > bestScore) {
                bestScore = score;
                bestClub = club;
            }
        }
    }

    return bestScore >= 0.78 ? bestClub : null;
}

export function matchFootballerFromPool(raw: string, pool: CommonPlayer[]): CommonPlayer | null {
    const folded = foldAscii(raw);
    if (folded.length < 2 || pool.length === 0) return null;
    const compact = folded.replace(/\s+/g, '');
    const phon = phoneticKey(folded);
    const inputTokens = folded.split(' ').filter((t) => t.length >= 2);

    let bestPlayer: CommonPlayer | null = null;
    let bestScore = 0;

    for (const player of pool) {
        const names = [player.name, ...player.aliases];
        for (const name of names) {
            const nFold = foldAscii(name);
            if (!nFold || nFold.length < 2) continue;
            const nCompact = nFold.replace(/\s+/g, '');
            const nPhon = phoneticKey(nFold);
            const nTokens = nFold.split(' ').filter((t) => t.length >= 2);
            const lastToken = nTokens[nTokens.length - 1] || '';

            let score = 0;
            if (folded === nFold || compact === nCompact) {
                score = 1.0;
            } else if (nFold.length >= 4 && folded.includes(nFold)) {
                score = 0.95;
            } else if (lastToken.length >= 4 && (folded === lastToken || inputTokens.includes(lastToken))) {
                score = 0.91;
            } else {
                // Full name similarity
                const levFull = levenshteinSimilarity(compact, nCompact);
                const pFull = levenshteinSimilarity(phon, nPhon);
                if (levFull >= 0.75) score = Math.max(score, levFull);
                if (pFull >= 0.78) score = Math.max(score, pFull * 0.95);

                // Surname similarity for single-word spoken guesses (e.g. "şinayder", "kuarizma")
                if (lastToken.length >= 4) {
                    const lastPhon = phoneticKey(lastToken);
                    for (const tok of inputTokens) {
                        if (tok.length < 3) continue;
                        const tokPhon = phoneticKey(tok);
                        const lSim = levenshteinSimilarity(tok, lastToken);
                        const pSim = levenshteinSimilarity(tokPhon, lastPhon);
                        if (lSim >= 0.75) score = Math.max(score, lSim * 0.96);
                        if (pSim >= 0.78) score = Math.max(score, pSim * 0.94);
                    }
                    // Also compare full spoken phrase (like "şinayder" or "drogba") against surname
                    const fullVsLast = levenshteinSimilarity(phon, lastPhon);
                    if (fullVsLast >= 0.78) score = Math.max(score, fullVsLast * 0.93);
                }
            }

            if (score > bestScore) {
                bestScore = score;
                bestPlayer = player;
            }
        }
    }

    return bestScore >= 0.74 ? bestPlayer : null;
}
