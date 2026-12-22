import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomInt } from 'crypto';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';
import {
    ISIM_SEHIR_CATEGORIES,
    IsimSehirCategory,
    PLAYABLE_LETTERS,
    validateCategoryEntry,
} from './turkish-dictionary';

export type IsimSehirPhase = 'lobby' | 'writing' | 'voting' | 'round_results' | 'match_over';

export interface IsimSehirPlayer {
    userId: string;
    displayName: string;
    totalScore: number;
    submitted: boolean;
    finishRank: number | null;
    disconnected: boolean;
}

export interface PendingVoteItem {
    itemId: string;
    userId: string;
    displayName: string;
    category: IsimSehirCategory;
    rawAnswer: string;
    normalized: string;
    approvals: string[];
    rejections: string[];
}

export interface RoundCellResult {
    category: IsimSehirCategory;
    rawAnswer: string;
    normalized: string;
    status: 'empty' | 'accepted' | 'rejected';
    source: 'auto' | 'vote' | 'empty';
    reason?: string;
    points: number;
}

export interface RoundPlayerSummary {
    userId: string;
    displayName: string;
    finishRank: number | null;
    speedBonus: number;
    roundScore: number;
    totalScore: number;
    cells: Record<IsimSehirCategory, RoundCellResult>;
}

interface IsimSehirRoom {
    roomId: string;
    phase: IsimSehirPhase;
    hostUserId: string | null;
    totalRounds: number;
    roundSeconds: number;
    currentRound: number;
    currentLetter: string;
    usedLetters: Set<string>;
    phaseDeadline: number | null;
    fastCountdownTriggered: boolean;
    submissionOrder: string[];
    players: Map<string, IsimSehirPlayer>;
    drafts: Map<string, Partial<Record<IsimSehirCategory, string>>>;
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    hostTracker: GameHostTracker;
    pendingVotes: PendingVoteItem[];
    lastRoundResults: RoundPlayerSummary[];
    timer: NodeJS.Timeout | null;
}

export function getSpeedBonusForRank(finishRank: number | null, acceptedCount: number): number {
    if (!finishRank || acceptedCount < 3) return 0;
    if (finishRank === 1) return 15;
    if (finishRank === 2) return 10;
    if (finishRank === 3) return 5;
    return 2;
}

export function calculateRoundScores(
    entriesByPlayer: Array<{
        userId: string;
        displayName: string;
        finishRank?: number | null;
        validated: Record<IsimSehirCategory, { rawAnswer: string; normalized: string; accepted: boolean; source: 'auto' | 'vote' | 'empty'; reason?: string }>;
    }>,
): Array<{ userId: string; displayName: string; finishRank: number | null; speedBonus: number; roundScore: number; cells: Record<IsimSehirCategory, RoundCellResult> }> {
    const out = entriesByPlayer.map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        finishRank: p.finishRank ?? null,
        speedBonus: 0,
        roundScore: 0,
        cells: {} as Record<IsimSehirCategory, RoundCellResult>,
    }));

    for (const { key: cat } of ISIM_SEHIR_CATEGORIES) {
        const validCountByWord = new Map<string, number>();
        let totalValidPlayers = 0;

        for (const p of entriesByPlayer) {
            const v = p.validated[cat];
            if (v.accepted && v.normalized) {
                totalValidPlayers++;
                validCountByWord.set(v.normalized, (validCountByWord.get(v.normalized) || 0) + 1);
            }
        }

        for (let i = 0; i < entriesByPlayer.length; i++) {
            const v = entriesByPlayer[i].validated[cat];
            let points = 0;
            let status: RoundCellResult['status'] = 'empty';
            if (!v.rawAnswer.trim()) {
                status = 'empty';
            } else if (!v.accepted) {
                status = 'rejected';
            } else {
                status = 'accepted';
                if (totalValidPlayers === 1) {
                    points = 20; // Kategoride bilen tek kişi
                } else if ((validCountByWord.get(v.normalized) || 0) > 1) {
                    points = 5; // Aynı kelime
                } else {
                    points = 10; // Benzersiz doğru kelime
                }
            }
            out[i].roundScore += points;
            out[i].cells[cat] = {
                category: cat,
                rawAnswer: v.rawAnswer,
                normalized: v.normalized,
                status,
                source: v.source,
                reason: v.reason,
                points,
            };
        }
    }

    for (let i = 0; i < out.length; i++) {
        const acceptedCount = ISIM_SEHIR_CATEGORIES.filter(
            ({ key }) => out[i].cells[key]?.status === 'accepted',
        ).length;
        const bonus = getSpeedBonusForRank(out[i].finishRank, acceptedCount);
        out[i].speedBonus = bonus;
        out[i].roundScore += bonus;
    }

    return out;
}

@Injectable()
export class IsimSehirService implements OnModuleInit, OnModuleDestroy {
    private readonly rooms = new Map<string, IsimSehirRoom>();

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.registerStatusProvider('isim-sehir', (roomId) => {
            const room = this.rooms.get(roomId);
            if (!room) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            return {
                active: room.players.size > 0 || room.viewers.size > 0,
                participantCount: room.players.size,
                phaseLabel:
                    room.phase === 'lobby' ? 'Lobi'
                        : room.phase === 'writing' ? `Harf ${room.currentLetter}`
                            : room.phase === 'voting' ? 'Oylama'
                                : room.phase === 'round_results' ? 'Sonuçlar'
                                    : 'Bitti',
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

    private getOrCreate(roomId: string): IsimSehirRoom {
        let r = this.rooms.get(roomId);
        if (!r) {
            r = {
                roomId,
                phase: 'lobby',
                hostUserId: null,
                hostTracker: new GameHostTracker(),
                totalRounds: 5,
                roundSeconds: 60,
                currentRound: 0,
                currentLetter: '',
                usedLetters: new Set(),
                phaseDeadline: null,
                fastCountdownTriggered: false,
                submissionOrder: [],
                players: new Map(),
                drafts: new Map(),
                viewers: new Map(),
                pendingVotes: [],
                lastRoundResults: [],
                timer: null,
            };
            this.rooms.set(roomId, r);
        }
        return r;
    }

    private clearTimer(r: IsimSehirRoom): void {
        if (r.timer) {
            clearTimeout(r.timer);
            r.timer = null;
        }
    }

    private buildSnapshot(r: IsimSehirRoom, forUserId: string) {
        const players = Array.from(r.players.values()).sort((a, b) => b.totalScore - a.totalScore);
        return {
            roomId: r.roomId,
            phase: r.phase,
            hostUserId: r.hostUserId,
            totalRounds: r.totalRounds,
            roundSeconds: r.roundSeconds,
            currentRound: r.currentRound,
            currentLetter: r.currentLetter,
            phaseDeadline: r.phaseDeadline,
            fastCountdownTriggered: r.fastCountdownTriggered,
            categories: ISIM_SEHIR_CATEGORIES,
            players,
            myDraft: r.drafts.get(forUserId) || {},
            pendingVotes: r.pendingVotes.map((v) => ({
                itemId: v.itemId,
                userId: v.userId,
                displayName: v.displayName,
                category: v.category,
                rawAnswer: v.rawAnswer,
                approvals: v.approvals.length,
                rejections: v.rejections.length,
                myVote: v.approvals.includes(forUserId) ? 'approve' : v.rejections.includes(forUserId) ? 'reject' : null,
            })),
            lastRoundResults: r.lastRoundResults,
        };
    }

    private refreshHost(r: IsimSehirRoom): void {
        const activeUserIds: string[] = [];
        for (const v of r.viewers.values()) {
            if (v.socket.connected) activeUserIds.push(v.userId);
        }
        r.hostUserId = r.hostTracker.syncWithActiveUserIds(activeUserIds);
    }

    private emitState(r: IsimSehirRoom): void {
        for (const v of r.viewers.values()) {
            if (v.socket.connected) {
                v.socket.emit('isimsehir:state', this.buildSnapshot(r, v.userId));
            }
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const r = this.rooms.get(roomId);
        if (!r) return true;
        const connectedPlayers = Array.from(r.players.values()).filter((p) => !p.disconnected).length;
        if (r.viewers.size === 0 && connectedPlayers === 0) {
            this.clearTimer(r);
            this.rooms.delete(roomId);
            this.activityRoomService.notifyOverviewChanged(roomId);
            return true;
        }
        return false;
    }

    private id(client: Socket, fallback?: { roomId?: string; userId?: string; displayName?: string }) {
        return {
            roomId: (client as any).roomId || fallback?.roomId || 'main',
            userId: (client as any).deviceId || fallback?.userId || client.id,
            displayName: (client as any).username || fallback?.displayName || 'Oyuncu',
        };
    }

    public joinView(client: Socket, data?: { roomId?: string; userId?: string; displayName?: string }) {
        const { roomId, userId, displayName } = this.id(client, data);
        const r = this.getOrCreate(roomId);
        r.viewers.set(client.id, { socket: client, userId, displayName });
        r.hostTracker.join(userId);
        this.refreshHost(r);

        const existing = r.players.get(userId);
        if (existing) {
            existing.disconnected = false;
            existing.displayName = displayName;
        } else if (r.phase === 'lobby') {
            r.players.set(userId, {
                userId,
                displayName,
                totalScore: 0,
                submitted: false,
                finishRank: null,
                disconnected: false,
            });
        }

        const snapshot = this.buildSnapshot(r, userId);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true, snapshot };
    }

    private getActivePlayerIds(r: IsimSehirRoom): string[] {
        return Array.from(r.players.values())
            .filter((p) => !p.disconnected)
            .map((p) => p.userId);
    }

    private haveAllActivePlayersVoted(r: IsimSehirRoom): boolean {
        const activeIds = this.getActivePlayerIds(r);
        if (activeIds.length === 0) return true;
        return r.pendingVotes.every((item) =>
            activeIds.every((uid) => item.approvals.includes(uid) || item.rejections.includes(uid)),
        );
    }

    public leaveView(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: true };
        r.viewers.delete(client.id);
        r.players.delete(userId);
        r.drafts.delete(userId);
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            if (r.phase === 'voting' && this.haveAllActivePlayersVoted(r)) {
                this.finalizeVoting(r);
            } else {
                this.emitState(r);
            }
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
        return { ok: true };
    }

    public updateSettings(client: Socket, data: { totalRounds?: number; roundSeconds?: number }) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Ayarları yalnızca oda sahibi değiştirebilir.' };
        }
        if (data.totalRounds && [3, 5, 7].includes(data.totalRounds)) r.totalRounds = data.totalRounds;
        if (data.roundSeconds && [45, 60, 90].includes(data.roundSeconds)) r.roundSeconds = data.roundSeconds;
        this.emitState(r);
        return { ok: true };
    }

    public startGame(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.getOrCreate(roomId);
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Oyunu yalnızca oyuna ilk giren oyun sahibi başlatabilir.' };
        }
        if (r.players.size < 1) {
            return { ok: false, error: 'En az 1 oyuncu gerekli.' };
        }

        // Tüm aktif izleyicileri oyuna dahil et ve puanları sıfırla
        for (const v of r.viewers.values()) {
            if (!r.players.has(v.userId)) {
                r.players.set(v.userId, {
                    userId: v.userId,
                    displayName: v.displayName,
                    totalScore: 0,
                    submitted: false,
                    finishRank: null,
                    disconnected: false,
                });
            }
        }
        for (const p of r.players.values()) p.totalScore = 0;
        r.currentRound = 0;
        r.usedLetters.clear();
        r.lastRoundResults = [];
        this.startNextRound(r);
        return { ok: true };
    }

    public nextRoundByHost(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Sadece oda sahibi sonraki tura geçebilir.' };
        }
        if (r.phase === 'voting') {
            this.finalizeVoting(r);
            return { ok: true };
        }
        if (r.phase === 'round_results') {
            this.startNextRound(r);
            return { ok: true };
        }
        return { ok: false };
    }

    private drawLetter(r: IsimSehirRoom): string {
        const available = PLAYABLE_LETTERS.filter((l) => !r.usedLetters.has(l));
        const pool = available.length > 0 ? available : PLAYABLE_LETTERS;
        if (available.length === 0) r.usedLetters.clear();
        const chosen = pool[randomInt(pool.length)];
        r.usedLetters.add(chosen);
        return chosen;
    }

    private startNextRound(r: IsimSehirRoom): void {
        this.clearTimer(r);
        if (r.currentRound >= r.totalRounds) {
            r.phase = 'match_over';
            r.phaseDeadline = null;
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(r.roomId);
            return;
        }

        r.currentRound++;
        r.currentLetter = this.drawLetter(r);
        r.phase = 'writing';
        r.fastCountdownTriggered = false;
        r.submissionOrder = [];
        r.pendingVotes = [];
        r.drafts.clear();
        for (const p of r.players.values()) {
            p.submitted = false;
            p.finishRank = null;
            r.drafts.set(p.userId, {});
        }
        r.phaseDeadline = Date.now() + r.roundSeconds * 1000;

        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId)) return;
            this.endWritingPhase(r);
        }, r.roundSeconds * 1000);

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    public saveDraft(client: Socket, answers: Partial<Record<IsimSehirCategory, string>>) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'writing' || !r.players.has(userId)) return { ok: false };
        const clean: Partial<Record<IsimSehirCategory, string>> = {};
        for (const { key } of ISIM_SEHIR_CATEGORIES) {
            clean[key] = typeof answers?.[key] === 'string' ? answers[key]!.slice(0, 48) : '';
        }
        r.drafts.set(userId, clean);
        return { ok: true };
    }

    public submitAnswers(client: Socket, answers?: Partial<Record<IsimSehirCategory, string>>) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'writing') return { ok: false };
        const player = r.players.get(userId);
        if (!player) return { ok: false };

        if (answers) {
            this.saveDraft(client, answers);
        }
        if (!player.submitted) {
            player.submitted = true;
            if (!r.submissionOrder.includes(userId)) {
                r.submissionOrder.push(userId);
            }
            player.finishRank = r.submissionOrder.indexOf(userId) + 1;
        }

        const draft = r.drafts.get(userId) || {};
        const filledCount = ISIM_SEHIR_CATEGORIES.filter(({ key }) => (draft[key] || '').trim().length >= 2).length;

        // Tüm aktif oyuncular gönderdiyse hemen değerlendir
        const activePlayers = Array.from(r.players.values()).filter((p) => !p.disconnected);
        if (activePlayers.length > 0 && activePlayers.every((p) => p.submitted)) {
            this.endWritingPhase(r);
            return { ok: true };
        }

        // İlk bitiren oyuncu süreyi 15 sn'ye indirir
        if (!r.fastCountdownTriggered && filledCount >= 4 && r.phaseDeadline) {
            const left = r.phaseDeadline - Date.now();
            if (left > 15000) {
                r.fastCountdownTriggered = true;
                r.phaseDeadline = Date.now() + 15000;
                this.clearTimer(r);
                r.timer = setTimeout(() => {
                    r.timer = null;
                    if (!this.rooms.has(r.roomId)) return;
                    this.endWritingPhase(r);
                }, 15000);
            }
        }

        this.emitState(r);
        return { ok: true };
    }

    private endWritingPhase(r: IsimSehirRoom): void {
        this.clearTimer(r);
        const pending: PendingVoteItem[] = [];
        let itemCounter = 0;

        for (const p of r.players.values()) {
            const draft = r.drafts.get(p.userId) || {};
            for (const { key: cat } of ISIM_SEHIR_CATEGORIES) {
                const raw = draft[cat] || '';
                const val = validateCategoryEntry(cat, r.currentLetter, raw);
                if (val.status === 'pending_vote') {
                    itemCounter++;
                    pending.push({
                        itemId: `${r.currentRound}-${itemCounter}`,
                        userId: p.userId,
                        displayName: p.displayName,
                        category: cat,
                        rawAnswer: raw.trim(),
                        normalized: val.normalized,
                        approvals: [],
                        rejections: [],
                    });
                }
            }
        }

        if (pending.length > 0) {
            r.pendingVotes = pending;
            r.phase = 'voting';
            r.phaseDeadline = null;
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(r.roomId);
        } else {
            this.finalizeVoting(r);
        }
    }

    public castVote(client: Socket, itemId: string, approve: boolean) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'voting') return { ok: false };
        const voter = r.players.get(userId);
        if (!voter || voter.disconnected) return { ok: false, error: 'Sadece aktif oyuncular oy kullanabilir.' };
        const item = r.pendingVotes.find((v) => v.itemId === itemId);
        if (!item) return { ok: false };

        item.approvals = item.approvals.filter((id) => id !== userId);
        item.rejections = item.rejections.filter((id) => id !== userId);
        if (approve) item.approvals.push(userId);
        else item.rejections.push(userId);

        if (this.haveAllActivePlayersVoted(r)) {
            this.finalizeVoting(r);
            return { ok: true };
        }
        this.emitState(r);
        return { ok: true };
    }

    private finalizeVoting(r: IsimSehirRoom): void {
        this.clearTimer(r);

        const voteMap = new Map<string, boolean>();
        for (const item of r.pendingVotes) {
            // Eşitlik durumunda kabul edilir (arkadaş ortamı dostu)
            voteMap.set(`${item.userId}:${item.category}`, item.approvals.length >= item.rejections.length);
        }

        const prepared = Array.from(r.players.values()).map((p) => {
            const draft = r.drafts.get(p.userId) || {};
            const validated = {} as Record<IsimSehirCategory, { rawAnswer: string; normalized: string; accepted: boolean; source: 'auto' | 'vote' | 'empty'; reason?: string }>;

            for (const { key: cat } of ISIM_SEHIR_CATEGORIES) {
                const raw = (draft[cat] || '').trim();
                const res = validateCategoryEntry(cat, r.currentLetter, raw);
                if (res.status === 'empty') {
                    validated[cat] = { rawAnswer: '', normalized: '', accepted: false, source: 'empty' };
                } else if (res.status === 'auto_accept') {
                    validated[cat] = { rawAnswer: raw, normalized: res.normalized, accepted: true, source: 'auto', reason: 'Sözlük onaylı' };
                } else if (res.status === 'auto_reject') {
                    validated[cat] = { rawAnswer: raw, normalized: res.normalized, accepted: false, source: 'auto', reason: res.reason };
                } else {
                    const votedOk = voteMap.get(`${p.userId}:${cat}`) ?? true;
                    validated[cat] = {
                        rawAnswer: raw,
                        normalized: res.normalized,
                        accepted: votedOk,
                        source: 'vote',
                        reason: votedOk ? 'Oyla kabul' : 'Oyla red',
                    };
                }
            }
            return { userId: p.userId, displayName: p.displayName, finishRank: p.finishRank, validated };
        });

        const scored = calculateRoundScores(prepared);
        const summaries: RoundPlayerSummary[] = scored.map((s) => {
            const p = r.players.get(s.userId)!;
            p.totalScore += s.roundScore;
            return {
                userId: s.userId,
                displayName: s.displayName,
                finishRank: s.finishRank,
                speedBonus: s.speedBonus,
                roundScore: s.roundScore,
                totalScore: p.totalScore,
                cells: s.cells,
            };
        }).sort((a, b) => b.roundScore - a.roundScore);

        r.lastRoundResults = summaries;
        r.pendingVotes = [];
        r.phase = r.currentRound >= r.totalRounds ? 'match_over' : 'round_results';
        r.phaseDeadline = r.phase === 'round_results' ? Date.now() + 9000 : null;

        if (r.phase === 'round_results') {
            r.timer = setTimeout(() => {
                r.timer = null;
                if (!this.rooms.has(r.roomId)) return;
                this.startNextRound(r);
            }, 9000);
        }

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private handleLeaveRoom(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean): void {
        const r = this.rooms.get(roomId);
        if (!r) return;
        r.viewers.delete(socketId);
        const p = r.players.get(userId);
        if (p) {
            if (isExplicitLeave) {
                r.players.delete(userId);
                r.drafts.delete(userId);
            } else {
                p.disconnected = true;
            }
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            if (r.phase === 'voting' && this.haveAllActivePlayersVoted(r)) {
                this.finalizeVoting(r);
            } else {
                this.emitState(r);
            }
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
    }
}
