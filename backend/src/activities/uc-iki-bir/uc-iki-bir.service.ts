import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';
import { CLUBS_CATALOG } from './clubs-catalog';
import { transcribeWithGroq } from './groq-stt';
import { foldAscii, matchClubFromTranscript, matchFootballerFromPool } from './phonetic-match';
import {
    ClubInfo,
    CommonPlayer,
    FeedEntry,
    ObjectionVoteState,
    RoundBanner,
    UcIkiBirPhase,
    UcIkiBirSeat,
    UcIkiBirSnapshot,
} from './uc-iki-bir.types';
import { fetchCommonPlayers, searchClubFallback, verifyPlayerPlayedForBoth } from './wikidata-football';

const COUNTDOWN_MS = 3000;
const MAX_SIMUL_GAP_MS = 1800;
const TEAM_GRACE_MS = 5000;
const MAX_VOICE_B64_CHARS = 550000; // ~400KB raw wav
const CLUB_PROMPT_HINT = CLUBS_CATALOG.slice(0, 60).map((c) => c.name).join(', ');

interface QueuedGuess {
    userId: string;
    displayName: string;
    rawText: string;
    spokenAtMs: number;
}

interface UcIkiBirRoom {
    roomId: string;
    phase: UcIkiBirPhase;
    hostUserId: string | null;
    hostTracker: GameHostTracker;
    targetScore: 3 | 5 | 7;
    guessSeconds: number;
    phaseDeadline: number | null;
    roundNumber: number;
    roundToken: number;
    goAt: number;
    seats: [UcIkiBirSeat | null, UcIkiBirSeat | null];
    commonPlayers: CommonPlayer[] | null;
    commonLoadFailed: boolean;
    usedPlayers: string[];
    queuedGuesses: QueuedGuess[];
    feed: FeedEntry[];
    banner: RoundBanner | null;
    vote: ObjectionVoteState | null;
    winnerUserId: string | null;
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    timer: NodeJS.Timeout | null;
    feedCounter: number;
}

@Injectable()
export class UcIkiBirService implements OnModuleInit, OnModuleDestroy {
    private readonly rooms = new Map<string, UcIkiBirRoom>();
    private sharedRuntimeGroqKey = '';

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.registerStatusProvider('uc-iki-bir', (roomId) => {
            const r = this.rooms.get(roomId);
            if (!r) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            const seated = r.seats.filter(Boolean).length;
            return {
                active: seated > 0 || r.viewers.size > 0,
                participantCount: seated,
                phaseLabel:
                    r.phase === 'lobby' ? 'Lobi'
                        : r.phase === 'countdown' ? '3-2-1'
                            : r.phase === 'speak_teams' ? 'Takım'
                                : r.phase === 'guessing' ? 'Tahmin'
                                    : r.phase === 'voting' ? 'Oylama'
                                        : r.phase === 'match_over' ? 'Bitti'
                                            : 'Hazır',
            };
        });
        this.activityRoomService.registerLeaveListener((roomId, socketId, userId, isExplicitLeave) => {
            this.handleLeaveRoom(roomId, socketId, userId, isExplicitLeave);
        });
    }

    onModuleDestroy(): void {
        for (const r of this.rooms.values()) {
            if (r.timer) clearTimeout(r.timer);
        }
        this.rooms.clear();
    }

    private getGroqKey(): string {
        return (this.sharedRuntimeGroqKey || process.env.GROQ_API_KEY || '').trim();
    }

    private getOrCreate(roomId: string): UcIkiBirRoom {
        let r = this.rooms.get(roomId);
        if (!r) {
            r = {
                roomId,
                phase: 'lobby',
                hostUserId: null,
                hostTracker: new GameHostTracker(),
                targetScore: 5,
                guessSeconds: 25,
                phaseDeadline: null,
                roundNumber: 0,
                roundToken: 0,
                goAt: 0,
                seats: [null, null],
                commonPlayers: null,
                commonLoadFailed: false,
                usedPlayers: [],
                queuedGuesses: [],
                feed: [],
                banner: null,
                vote: null,
                winnerUserId: null,
                viewers: new Map(),
                timer: null,
                feedCounter: 0,
            };
            this.rooms.set(roomId, r);
        }
        return r;
    }

    private clearTimer(r: UcIkiBirRoom): void {
        if (r.timer) {
            clearTimeout(r.timer);
            r.timer = null;
        }
    }

    private refreshHost(r: UcIkiBirRoom): void {
        const active: string[] = [];
        for (const v of r.viewers.values()) {
            if (v.socket.connected) active.push(v.userId);
        }
        r.hostUserId = r.hostTracker.syncWithActiveUserIds(active);
    }

    private pushFeed(
        r: UcIkiBirRoom,
        userId: string,
        displayName: string,
        text: string,
        kind: FeedEntry['kind'],
        detail?: string,
    ): void {
        r.feedCounter++;
        r.feed.push({
            id: `${r.roundNumber}-${r.feedCounter}`,
            userId,
            displayName,
            text,
            kind,
            detail,
            at: Date.now(),
        });
        if (r.feed.length > 18) r.feed.shift();
    }

    private buildSnapshot(r: UcIkiBirRoom, forUserId: string): UcIkiBirSnapshot {
        return {
            roomId: r.roomId,
            phase: r.phase,
            hostUserId: r.hostUserId,
            targetScore: r.targetScore,
            guessSeconds: r.guessSeconds,
            groqConfigured: this.getGroqKey().length > 0,
            phaseDeadline: r.phaseDeadline,
            roundNumber: r.roundNumber,
            seats: [
                r.seats[0] ? { ...r.seats[0] } : null,
                r.seats[1] ? { ...r.seats[1] } : null,
            ],
            commonCount: r.commonPlayers ? r.commonPlayers.length : null,
            usedPlayers: [...r.usedPlayers],
            feed: [...r.feed],
            banner: r.banner ? { ...r.banner, sampleAnswers: r.banner.sampleAnswers ? [...r.banner.sampleAnswers] : undefined } : null,
            vote: r.vote
                ? {
                    proposedByUserId: r.vote.proposedByUserId,
                    proposedByName: r.vote.proposedByName,
                    playerName: r.vote.playerName,
                    club0Name: r.vote.club0Name,
                    club1Name: r.vote.club1Name,
                    approvals: r.vote.approvals.length,
                    rejections: r.vote.rejections.length,
                    myVote: r.vote.approvals.includes(forUserId)
                        ? 'approve'
                        : r.vote.rejections.includes(forUserId)
                            ? 'reject'
                            : null,
                }
                : null,
            winnerUserId: r.winnerUserId,
        };
    }

    private emitState(r: UcIkiBirRoom): void {
        for (const v of r.viewers.values()) {
            if (v.socket.connected) {
                v.socket.emit('ucikibir:state', this.buildSnapshot(r, v.userId));
            }
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const r = this.rooms.get(roomId);
        if (!r) return true;
        const aliveSeat = r.seats.some((s) => s && !s.disconnected);
        if (r.viewers.size === 0 && !aliveSeat) {
            this.clearTimer(r);
            this.rooms.delete(roomId);
            this.activityRoomService.notifyOverviewChanged(roomId);
            return true;
        }
        return false;
    }

    private id(client: Socket, fallback?: any) {
        return {
            roomId: (client as any).roomId || fallback?.roomId || 'main',
            userId: (client as any).deviceId || fallback?.userId || client.id,
            displayName: (client as any).username || fallback?.displayName || 'Oyuncu',
        };
    }

    private findSeat(r: UcIkiBirRoom, userId: string): UcIkiBirSeat | null {
        if (r.seats[0]?.userId === userId) return r.seats[0];
        if (r.seats[1]?.userId === userId) return r.seats[1];
        return null;
    }

    private getSampleAnswers(r: UcIkiBirRoom, max = 5): string[] {
        if (!r.commonPlayers || r.commonPlayers.length === 0) return [];
        const usedSet = new Set(r.usedPlayers.map((n) => foldAscii(n)));
        return r.commonPlayers
            .filter((p) => !usedSet.has(foldAscii(p.name)))
            .slice(0, max)
            .map((p) => p.name);
    }

    private pauseRound(r: UcIkiBirRoom, banner: RoundBanner): void {
        this.clearTimer(r);
        r.roundToken++;
        r.phase = 'round_paused';
        r.phaseDeadline = null;
        r.vote = null;
        r.queuedGuesses = [];
        for (const s of r.seats) {
            if (s) s.isTranscribing = false;
        }
        r.banner = banner;
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private awardPoint(r: UcIkiBirRoom, winnerSeat: UcIkiBirSeat, playerName: string, viaVote = false): void {
        this.clearTimer(r);
        r.roundToken++;
        winnerSeat.score++;
        r.usedPlayers.push(playerName);
        r.queuedGuesses = [];
        r.vote = null;

        this.pushFeed(
            r,
            winnerSeat.userId,
            winnerSeat.displayName,
            playerName,
            'guess_ok',
            viaVote ? 'Oyla kabul edildi (+1)' : 'Doğru! (+1)',
        );

        const samples = this.getSampleAnswers(r, 4);
        if (winnerSeat.score >= r.targetScore) {
            r.phase = 'match_over';
            r.phaseDeadline = null;
            r.winnerUserId = winnerSeat.userId;
            r.banner = {
                kind: 'point',
                title: `🏆 ${winnerSeat.displayName} kazandı! (${r.seats[0]?.score ?? 0} - ${r.seats[1]?.score ?? 0})`,
                subtitle: `Son cevap: ${playerName}`,
                sampleAnswers: samples,
            };
        } else {
            r.phase = 'round_paused';
            r.phaseDeadline = null;
            r.banner = {
                kind: 'point',
                title: `⚽ +1 Puan: ${winnerSeat.displayName}!`,
                subtitle: `${playerName}${viaVote ? ' (oylamayla onaylandı)' : ''}`,
                sampleAnswers: samples,
            };
        }

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    public joinView(client: Socket, data?: any) {
        const { roomId, userId, displayName } = this.id(client, data);
        const r = this.getOrCreate(roomId);
        r.viewers.set(client.id, { socket: client, userId, displayName });
        r.hostTracker.join(userId);
        this.refreshHost(r);

        const seat = this.findSeat(r, userId);
        if (seat) {
            seat.disconnected = false;
            seat.displayName = displayName;
        }

        const snapshot = this.buildSnapshot(r, userId);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true, snapshot };
    }

    public leaveView(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: true };
        r.viewers.delete(client.id);
        for (const idx of [0, 1] as const) {
            if (r.seats[idx]?.userId === userId) {
                if (r.phase === 'lobby' || r.phase === 'match_over' || r.phase === 'round_paused') {
                    r.seats[idx] = null;
                } else {
                    r.seats[idx]!.disconnected = true;
                }
            }
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.checkVoteCompletion(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
        return { ok: true };
    }

    public sit(client: Socket, seatIndex?: 0 | 1) {
        const { roomId, userId, displayName } = this.id(client);
        const r = this.getOrCreate(roomId);
        const existing = this.findSeat(r, userId);
        if (existing) {
            existing.disconnected = false;
            existing.displayName = displayName;
            this.emitState(r);
            return { ok: true };
        }
        let target: 0 | 1 | -1 = -1;
        if (seatIndex === 0 && !r.seats[0]) target = 0;
        else if (seatIndex === 1 && !r.seats[1]) target = 1;
        else if (!r.seats[0]) target = 0;
        else if (!r.seats[1]) target = 1;

        if (target === -1) return { ok: false, error: 'Her iki koltuk da dolu.' };

        r.seats[target] = {
            seatIndex: target,
            userId,
            displayName,
            score: 0,
            disconnected: false,
            spokenClub: null,
            clubSpokenAtOffsetMs: null,
            lastRejectedGuess: null,
            isTranscribing: false,
        };
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    public stand(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: true };
        for (const idx of [0, 1] as const) {
            if (r.seats[idx]?.userId === userId) {
                r.seats[idx] = null;
            }
        }
        if (r.phase === 'countdown' || r.phase === 'speak_teams' || r.phase === 'guessing') {
            this.pauseRound(r, {
                kind: 'fault',
                title: 'Oyuncu masadan kalktı',
                subtitle: 'Yeni tur için iki oyuncunun oturup oyun sahibinin sayacı başlatması gerekiyor.',
            });
        } else {
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
        return { ok: true };
    }

    public updateSettings(client: Socket, data: { targetScore?: number; guessSeconds?: number }) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Ayarları yalnızca oyun sahibi değiştirebilir.' };
        }
        if (data?.targetScore === 3 || data?.targetScore === 5 || data?.targetScore === 7) {
            r.targetScore = data.targetScore;
        }
        if (data?.guessSeconds === 20 || data?.guessSeconds === 25 || data?.guessSeconds === 30) {
            r.guessSeconds = data.guessSeconds;
        }
        this.emitState(r);
        return { ok: true };
    }

    public setApiKey(client: Socket, apiKey: string) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'API anahtarını yalnızca oyun sahibi girebilir.' };
        }
        const cleaned = (apiKey || '').trim();
        if (!cleaned || !cleaned.startsWith('gsk_')) {
            return { ok: false, error: 'Geçerli bir Groq API anahtarı girin (gsk_... ile başlar).' };
        }
        this.sharedRuntimeGroqKey = cleaned;
        this.emitState(r);
        return { ok: true };
    }

    public resetMatch(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Sıfırlama yetkisi oyun sahibindedir.' };
        }
        this.clearTimer(r);
        r.roundToken++;
        r.phase = 'lobby';
        r.phaseDeadline = null;
        r.roundNumber = 0;
        r.commonPlayers = null;
        r.commonLoadFailed = false;
        r.usedPlayers = [];
        r.queuedGuesses = [];
        r.feed = [];
        r.banner = null;
        r.vote = null;
        r.winnerUserId = null;
        for (const s of r.seats) {
            if (!s) continue;
            s.score = 0;
            s.spokenClub = null;
            s.clubSpokenAtOffsetMs = null;
            s.lastRejectedGuess = null;
            s.isTranscribing = false;
        }
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    /**
     * Oyun sahibi her seferinde sayacı manuel başlatır (tur sonu, hata veya uyarı sonrası dahil).
     */
    public startCountdown(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.getOrCreate(roomId);
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: '3-2-1 sayacını yalnızca oyun sahibi başlatabilir.' };
        }
        if (!r.seats[0] || !r.seats[1]) {
            return { ok: false, error: 'Başlamak için iki oyuncunun da koltuğa oturması gerekiyor.' };
        }
        if (r.phase === 'countdown' || r.phase === 'speak_teams' || r.phase === 'guessing') {
            return { ok: false, error: 'Tur zaten devam ediyor.' };
        }

        if (r.phase === 'match_over') {
            r.seats[0].score = 0;
            r.seats[1].score = 0;
            r.usedPlayers = [];
            r.roundNumber = 0;
            r.winnerUserId = null;
        }

        this.clearTimer(r);
        r.roundToken++;
        const token = r.roundToken;
        r.roundNumber++;
        r.phase = 'countdown';
        r.phaseDeadline = Date.now() + COUNTDOWN_MS;
        r.banner = null;
        r.vote = null;
        r.commonPlayers = null;
        r.commonLoadFailed = false;
        r.queuedGuesses = [];
        for (const s of r.seats) {
            if (!s) continue;
            s.spokenClub = null;
            s.clubSpokenAtOffsetMs = null;
            s.lastRejectedGuess = null;
            s.isTranscribing = false;
        }

        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId) || r.roundToken !== token) return;
            this.enterSpeakTeams(r, token);
        }, COUNTDOWN_MS);

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
        return { ok: true };
    }

    private enterSpeakTeams(r: UcIkiBirRoom, token: number): void {
        r.phase = 'speak_teams';
        r.goAt = Date.now();
        r.phaseDeadline = r.goAt + TEAM_GRACE_MS;

        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId) || r.roundToken !== token || r.phase !== 'speak_teams') return;
            const s0 = r.seats[0];
            const s1 = r.seats[1];
            const missing: string[] = [];
            if (!s0?.spokenClub) missing.push(s0?.displayName || 'Oyuncu 1');
            if (!s1?.spokenClub) missing.push(s1?.displayName || 'Oyuncu 2');
            this.pauseRound(r, {
                kind: 'fault',
                title: '⚠️ Takım algılanamadı!',
                subtitle: `${missing.join(' ve ')} takım söylemedi veya anlaşılamadı. Oyun sahibi sayacı yeniden başlatabilir.`,
            });
        }, TEAM_GRACE_MS);

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    public async handleVoiceUtterance(
        client: Socket,
        data: { audioBase64?: string; durationMs?: number; clientOffsetMs?: number },
    ) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || (r.phase !== 'speak_teams' && r.phase !== 'guessing')) return { ok: false };
        const seat = this.findSeat(r, userId);
        if (!seat) return { ok: false, error: 'Sadece oturan oyuncular konuşabilir.' };

        const apiKey = this.getGroqKey();
        if (!apiKey) {
            return { ok: false, error: 'GROQ_API_KEY tanımlı değil. Oyun sahibi lobiden ekleyebilir.' };
        }

        const b64 = data?.audioBase64 || '';
        if (!b64 || b64.length > MAX_VOICE_B64_CHARS) {
            return { ok: false, error: 'Ses kaydı çok uzun veya boş.' };
        }

        const durationMs = Math.min(3500, Math.max(200, Number(data?.durationMs) || 800));
        const spokenAtMs = Math.max(r.goAt, Date.now() - durationMs);
        const token = r.roundToken;

        seat.isTranscribing = true;
        this.emitState(r);

        let wavBuf: Buffer;
        try {
            wavBuf = Buffer.from(b64, 'base64');
        } catch {
            seat.isTranscribing = false;
            this.emitState(r);
            return { ok: false };
        }

        const promptHint = !seat.spokenClub
            ? CLUB_PROMPT_HINT
            : (r.commonPlayers || []).slice(0, 50).map((p) => p.name).join(', ');

        const stt = await transcribeWithGroq(wavBuf, apiKey, promptHint);
        if (!this.rooms.has(roomId) || r.roundToken !== token) return { ok: true };

        seat.isTranscribing = false;
        if (!stt.ok) {
            this.pushFeed(r, seat.userId, seat.displayName, 'Ses hatası', 'system', stt.error);
            this.emitState(r);
            return { ok: false, error: stt.error };
        }
        if (!stt.text) {
            this.emitState(r);
            return { ok: true };
        }

        if (!seat.spokenClub && r.phase === 'speak_teams') {
            await this.handleTeamTranscript(r, seat, stt.text, spokenAtMs, token);
        } else {
            await this.handleGuessTranscript(r, seat, stt.text, spokenAtMs, token);
        }
        return { ok: true, text: stt.text };
    }

    public async handleTextInput(client: Socket, text: string) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || (r.phase !== 'speak_teams' && r.phase !== 'guessing')) return { ok: false };
        const seat = this.findSeat(r, userId);
        if (!seat) return { ok: false, error: 'Önce bir koltuğa oturun.' };
        const clean = (text || '').trim().slice(0, 80);
        if (!clean) return { ok: false };

        const spokenAtMs = Date.now();
        const token = r.roundToken;

        if (!seat.spokenClub && r.phase === 'speak_teams') {
            await this.handleTeamTranscript(r, seat, clean, spokenAtMs, token);
        } else if (r.phase === 'guessing' || r.phase === 'speak_teams') {
            await this.handleGuessTranscript(r, seat, clean, spokenAtMs, token);
        }
        return { ok: true };
    }

    public async handleTeamTranscript(
        r: UcIkiBirRoom,
        seat: UcIkiBirSeat,
        rawText: string,
        spokenAtMs: number,
        token: number,
    ): Promise<void> {
        if (r.phase !== 'speak_teams' || r.roundToken !== token || seat.spokenClub) return;

        let club = matchClubFromTranscript(rawText, CLUBS_CATALOG);
        if (!club) {
            club = await searchClubFallback(rawText);
        }
        if (!this.rooms.has(r.roomId) || r.roundToken !== token || r.phase !== 'speak_teams') return;

        if (!club) {
            this.pushFeed(r, seat.userId, seat.displayName, rawText, 'system', 'Takım eşleşmedi');
            this.emitState(r);
            return;
        }

        const offsetMs = Math.max(0, spokenAtMs - r.goAt);
        seat.spokenClub = club;
        seat.clubSpokenAtOffsetMs = offsetMs;
        this.pushFeed(r, seat.userId, seat.displayName, club.name, 'team', `${(offsetMs / 1000).toFixed(1)}s`);

        const s0 = r.seats[0];
        const s1 = r.seats[1];
        if (s0?.spokenClub && s1?.spokenClub) {
            // Aynı anda söyleme kontrolü
            const gap = Math.abs((s0.clubSpokenAtOffsetMs ?? 0) - (s1.clubSpokenAtOffsetMs ?? 0));
            if (gap > MAX_SIMUL_GAP_MS) {
                this.pauseRound(r, {
                    kind: 'fault',
                    title: '⚠️ Aynı anda söylemediniz!',
                    subtitle: `Fark ${(gap / 1000).toFixed(1)} saniye (${s0.spokenClub.name} vs ${s1.spokenClub.name}). Oyun sahibi sayacı yeniden başlatabilir.`,
                });
                return;
            }
            // Aynı takım kontrolü
            if (s0.spokenClub.qid === s1.spokenClub.qid) {
                this.pauseRound(r, {
                    kind: 'fault',
                    title: '⚠️ İkiniz de aynı takımı söylediniz!',
                    subtitle: `(${s0.spokenClub.name}) Oyun sahibi sayacı yeniden başlatabilir.`,
                });
                return;
            }

            this.enterGuessingPhase(r, s0.spokenClub, s1.spokenClub, token);
            return;
        }

        this.emitState(r);
    }

    private enterGuessingPhase(r: UcIkiBirRoom, club0: ClubInfo, club1: ClubInfo, token: number): void {
        this.clearTimer(r);
        r.phase = 'guessing';
        r.commonPlayers = null;
        r.commonLoadFailed = false;
        r.phaseDeadline = Date.now() + r.guessSeconds * 1000;

        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId) || r.roundToken !== token || r.phase !== 'guessing') return;
            this.pauseRound(r, {
                kind: 'timeout',
                title: '⌛ Süre doldu!',
                subtitle: `${club0.name} vs ${club1.name} için doğru futbolcu çıkmadı.`,
                sampleAnswers: this.getSampleAnswers(r, 5),
            });
        }, r.guessSeconds * 1000);

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);

        // Arka planda Wikidata ortak futbolcu havuzunu çek
        fetchCommonPlayers(club0.qid, club1.qid).then(async (res) => {
            if (!this.rooms.has(r.roomId) || r.roundToken !== token || r.phase !== 'guessing') return;
            if (res.ok) {
                r.commonPlayers = res.players;
                if (res.players.length === 0) {
                    this.pauseRound(r, {
                        kind: 'no_common',
                        title: '❌ Ortak futbolcu bulunamadı!',
                        subtitle: `${club0.name} ve ${club1.name} takımlarında ortak oynayan kayıtlı futbolcu yok.`,
                    });
                    return;
                }
            } else {
                r.commonLoadFailed = true;
            }

            // Bekleyen tahminleri konuşma zamanı sırasıyla değerlendir
            const pending = [...r.queuedGuesses].sort((a, b) => a.spokenAtMs - b.spokenAtMs);
            r.queuedGuesses = [];
            for (const g of pending) {
                const seat = this.findSeat(r, g.userId);
                if (seat && r.phase === 'guessing' && r.roundToken === token) {
                    await this.handleGuessTranscript(r, seat, g.rawText, g.spokenAtMs, token);
                }
            }
            if (r.phase === 'guessing' && r.roundToken === token) {
                this.emitState(r);
            }
        });
    }

    public async handleGuessTranscript(
        r: UcIkiBirRoom,
        seat: UcIkiBirSeat,
        rawText: string,
        spokenAtMs: number,
        token: number,
    ): Promise<void> {
        if (r.roundToken !== token) return;
        const s0 = r.seats[0];
        const s1 = r.seats[1];
        if (!s0?.spokenClub || !s1?.spokenClub) {
            // Karşı takım henüz çözülüyorsa kuyruğa al
            r.queuedGuesses.push({ userId: seat.userId, displayName: seat.displayName, rawText, spokenAtMs });
            return;
        }
        if (r.phase !== 'guessing') return;

        // Ortak futbolcu listesi hâlâ yükleniyorsa kuyruğa al
        if (r.commonPlayers === null && !r.commonLoadFailed) {
            r.queuedGuesses.push({ userId: seat.userId, displayName: seat.displayName, rawText, spokenAtMs });
            this.pushFeed(r, seat.userId, seat.displayName, rawText, 'system', 'Kontrol ediliyor...');
            this.emitState(r);
            return;
        }

        // Aynı takım adını tekrar yakaladıysa sessizce yoksay
        const foldedRaw = foldAscii(rawText);
        if (foldedRaw === foldAscii(s0.spokenClub.name) || foldedRaw === foldAscii(s1.spokenClub.name)) {
            return;
        }

        let matched: CommonPlayer | null = null;
        if (r.commonPlayers && r.commonPlayers.length > 0) {
            matched = matchFootballerFromPool(rawText, r.commonPlayers);
        }
        if (!matched) {
            matched = await verifyPlayerPlayedForBoth(rawText, s0.spokenClub.qid, s1.spokenClub.qid);
        }
        if (!this.rooms.has(r.roomId) || r.roundToken !== token || r.phase !== 'guessing') return;

        if (matched) {
            const alreadyUsed = r.usedPlayers.some((u) => foldAscii(u) === foldAscii(matched!.name));
            if (alreadyUsed) {
                this.pushFeed(r, seat.userId, seat.displayName, matched.name, 'guess_bad', 'Bu maçta daha önce söylendi!');
                this.emitState(r);
                return;
            }
            this.awardPoint(r, seat, matched.name, false);
            return;
        }

        seat.lastRejectedGuess = rawText;
        this.pushFeed(r, seat.userId, seat.displayName, rawText, 'guess_bad', 'Eşleşmedi (İtiraz edilebilir)');
        this.emitState(r);
    }

    public openObjection(client: Socket) {
        const { roomId, userId, displayName } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || (r.phase !== 'guessing' && r.phase !== 'round_paused')) return { ok: false };
        const seat = this.findSeat(r, userId);
        if (!seat || !seat.lastRejectedGuess) return { ok: false, error: 'İtiraz edilecek tahmin yok.' };
        const club0 = r.seats[0]?.spokenClub;
        const club1 = r.seats[1]?.spokenClub;
        if (!club0 || !club1) return { ok: false };

        this.clearTimer(r);
        r.roundToken++;
        r.phase = 'voting';
        r.phaseDeadline = null;
        r.vote = {
            proposedByUserId: userId,
            proposedByName: displayName,
            playerName: seat.lastRejectedGuess,
            club0Name: club0.name,
            club1Name: club1.name,
            approvals: [userId],
            rejections: [],
        };
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    public castVote(client: Socket, approve: boolean) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'voting' || !r.vote) return { ok: false };
        r.vote.approvals = r.vote.approvals.filter((id) => id !== userId);
        r.vote.rejections = r.vote.rejections.filter((id) => id !== userId);
        if (approve) r.vote.approvals.push(userId);
        else r.vote.rejections.push(userId);

        if (!this.checkVoteCompletion(r)) {
            this.emitState(r);
        }
        return { ok: true };
    }

    public finalizeVoteByHost(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'voting' || !r.vote) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Oylamayı yalnızca oyun sahibi bitirebilir.' };
        }
        this.resolveVote(r);
        return { ok: true };
    }

    private checkVoteCompletion(r: UcIkiBirRoom): boolean {
        if (r.phase !== 'voting' || !r.vote) return false;
        const activeIds = Array.from(new Set(
            Array.from(r.viewers.values()).filter((v) => v.socket.connected).map((v) => v.userId),
        ));
        if (activeIds.length === 0) return false;
        const allVoted = activeIds.every(
            (uid) => r.vote!.approvals.includes(uid) || r.vote!.rejections.includes(uid),
        );
        if (allVoted) {
            this.resolveVote(r);
            return true;
        }
        return false;
    }

    private resolveVote(r: UcIkiBirRoom): void {
        const v = r.vote;
        if (!v) return;
        const accepted = v.approvals.length > v.rejections.length;
        const seat = this.findSeat(r, v.proposedByUserId);
        if (accepted && seat) {
            this.awardPoint(r, seat, v.playerName, true);
        } else {
            this.pauseRound(r, {
                kind: 'vote_rejected',
                title: `👎 İtiraz reddedildi: ${v.playerName}`,
                subtitle: 'Oylama sonucu geçersiz sayıldı. Oyun sahibi sayacı yeniden başlatabilir.',
                sampleAnswers: this.getSampleAnswers(r, 4),
            });
        }
    }

    private handleLeaveRoom(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean): void {
        const r = this.rooms.get(roomId);
        if (!r) return;
        r.viewers.delete(socketId);
        for (const idx of [0, 1] as const) {
            if (r.seats[idx]?.userId === userId) {
                if (isExplicitLeave) r.seats[idx] = null;
                else r.seats[idx]!.disconnected = true;
            }
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            if (!this.checkVoteCompletion(r)) {
                this.emitState(r);
            }
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
    }
}
