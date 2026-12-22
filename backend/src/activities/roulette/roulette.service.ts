import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomInt } from 'crypto';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';
import {
    calculateBetReturn,
    RouletteBet,
    RoulettePhase,
    RoulettePlayerState,
    RouletteSnapshot,
} from './roulette.types';

const PLAYER_COLORS = ['#f97316', '#38bdf8', '#facc15', '#ec4899', '#a78bfa', '#4ade80', '#fb7185', '#e2e8f0'];
const STARTING_CHIPS = 10000;
const MIN_BET = 50;
const BETTING_MS = 18000;
const SPIN_MS = 5500;
const PAYOUT_MS = 4500;

interface RouletteRoom {
    roomId: string;
    roundNumber: number;
    phase: RoulettePhase;
    hostUserId: string | null;
    hostTracker: GameHostTracker;
    phaseDeadline: number | null;
    spinId: number;
    winningNumber: number | null;
    history: number[];
    players: RoulettePlayerState[];
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    timer: NodeJS.Timeout | null;
}

@Injectable()
export class RouletteService implements OnModuleInit, OnModuleDestroy {
    private readonly rooms = new Map<string, RouletteRoom>();

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.registerStatusProvider('roulette', (roomId) => {
            const r = this.rooms.get(roomId);
            if (!r) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            return {
                active: r.players.length > 0 || r.viewers.size > 0,
                participantCount: r.players.length,
                phaseLabel:
                    r.phase === 'waiting' ? 'Lobi'
                        : r.phase === 'betting' ? 'Bahis'
                            : r.phase === 'spinning' ? 'Dönüyor'
                                : 'Ödeme',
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

    private getOrCreate(roomId: string): RouletteRoom {
        let r = this.rooms.get(roomId);
        if (!r) {
            r = {
                roomId,
                roundNumber: 0,
                phase: 'waiting',
                hostUserId: null,
                hostTracker: new GameHostTracker(),
                phaseDeadline: null,
                spinId: 0,
                winningNumber: null,
                history: [],
                players: [],
                viewers: new Map(),
                timer: null,
            };
            this.rooms.set(roomId, r);
        }
        return r;
    }

    private clearTimer(r: RouletteRoom): void {
        if (r.timer) {
            clearTimeout(r.timer);
            r.timer = null;
        }
    }

    private refreshHost(r: RouletteRoom): void {
        const active: string[] = [];
        for (const v of r.viewers.values()) {
            if (v.socket.connected) active.push(v.userId);
        }
        r.hostUserId = r.hostTracker.syncWithActiveUserIds(active);
    }

    private buildSnapshot(r: RouletteRoom): RouletteSnapshot {
        return {
            roomId: r.roomId,
            roundNumber: r.roundNumber,
            phase: r.phase,
            hostUserId: r.hostUserId,
            phaseDeadline: r.phaseDeadline,
            spinId: r.spinId,
            winningNumber: r.winningNumber,
            history: [...r.history],
            players: r.players.map((p) => ({
                ...p,
                bets: p.bets.map((b) => ({ ...b })),
                lastBets: p.lastBets.map((b) => ({ ...b })),
            })),
        };
    }

    private emitState(r: RouletteRoom): void {
        const snap = this.buildSnapshot(r);
        for (const v of r.viewers.values()) {
            if (v.socket.connected) v.socket.emit('roulette:state', snap);
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const r = this.rooms.get(roomId);
        if (!r) return true;
        const alive = r.players.some((p) => !p.disconnected);
        if (r.viewers.size === 0 && !alive) {
            this.clearTimer(r);
            this.rooms.delete(roomId);
            this.activityRoomService.notifyOverviewChanged(roomId);
            return true;
        }
        return false;
    }

    private startBetting(r: RouletteRoom): void {
        this.clearTimer(r);
        r.phase = 'betting';
        r.phaseDeadline = Date.now() + BETTING_MS;
        for (const p of r.players) {
            p.bets = [];
            p.totalStaked = 0;
            p.lastWin = 0;
            p.lastNet = 0;
        }
        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId)) return;
            this.startSpin(r);
        }, BETTING_MS);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private startSpin(r: RouletteRoom): void {
        this.clearTimer(r);
        r.roundNumber++;
        r.spinId++;
        r.winningNumber = randomInt(37); // 0..36
        r.phase = 'spinning';
        r.phaseDeadline = Date.now() + SPIN_MS;

        for (const p of r.players) {
            if (p.bets.length > 0) {
                p.lastBets = p.bets.map((b) => ({ ...b }));
            }
        }

        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId)) return;
            this.settleSpin(r);
        }, SPIN_MS);

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private settleSpin(r: RouletteRoom): void {
        this.clearTimer(r);
        const winNum = r.winningNumber ?? 0;
        r.history.unshift(winNum);
        if (r.history.length > 14) r.history.pop();

        for (const p of r.players) {
            let returned = 0;
            for (const bet of p.bets) {
                returned += calculateBetReturn(bet, winNum);
            }
            p.chips += returned;
            p.lastWin = returned;
            p.lastNet = returned - p.totalStaked;
        }

        r.phase = 'payout';
        r.phaseDeadline = Date.now() + PAYOUT_MS;
        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId)) return;
            if (r.players.some((p) => !p.disconnected)) {
                this.startBetting(r);
            } else {
                r.phase = 'waiting';
                r.phaseDeadline = null;
                this.emitState(r);
            }
        }, PAYOUT_MS);

        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private id(client: Socket, fallback?: any) {
        return {
            roomId: (client as any).roomId || fallback?.roomId || 'main',
            userId: (client as any).deviceId || fallback?.userId || client.id,
            displayName: (client as any).username || fallback?.displayName || 'Oyuncu',
        };
    }

    public joinView(client: Socket, data?: any) {
        const { roomId, userId, displayName } = this.id(client, data);
        const r = this.getOrCreate(roomId);
        r.viewers.set(client.id, { socket: client, userId, displayName });
        r.hostTracker.join(userId);
        this.refreshHost(r);

        const existing = r.players.find((p) => p.userId === userId);
        if (existing) {
            existing.disconnected = false;
            existing.displayName = displayName;
        } else {
            r.players.push({
                userId,
                displayName,
                color: PLAYER_COLORS[r.players.length % PLAYER_COLORS.length],
                chips: STARTING_CHIPS,
                bets: [],
                lastBets: [],
                lastWin: 0,
                lastNet: 0,
                totalStaked: 0,
                disconnected: false,
            });
        }

        const snapshot = this.buildSnapshot(r);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true, snapshot };
    }

    public leaveView(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: true };
        r.viewers.delete(client.id);
        if (r.phase !== 'spinning') {
            r.players = r.players.filter((p) => p.userId !== userId);
        } else {
            const p = r.players.find((pl) => pl.userId === userId);
            if (p) p.disconnected = true;
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
        return { ok: true };
    }

    public startGame(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.getOrCreate(roomId);
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Oyunu yalnızca oyuna ilk giren oyun sahibi başlatabilir.' };
        }
        this.startBetting(r);
        return { ok: true };
    }

    public spinNow(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'betting') return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) {
            return { ok: false, error: 'Erken çevirme yetkisi oyun sahibindedir.' };
        }
        this.startSpin(r);
        return { ok: true };
    }

    private isValidBet(bet: RouletteBet): boolean {
        if (!bet || !Number.isInteger(bet.amount) || bet.amount < MIN_BET || bet.amount > 100000) return false;
        if (bet.kind === 'straight') return Number.isInteger(bet.number) && bet.number >= 0 && bet.number <= 36;
        if (bet.kind === 'dozen') return bet.dozen === 1 || bet.dozen === 2 || bet.dozen === 3;
        if (bet.kind === 'column') return bet.column === 1 || bet.column === 2 || bet.column === 3;
        if (bet.kind === 'color') return bet.color === 'red' || bet.color === 'black';
        if (bet.kind === 'parity') return bet.parity === 'even' || bet.parity === 'odd';
        if (bet.kind === 'half') return bet.half === 'low' || bet.half === 'high';
        return false;
    }

    public placeBet(client: Socket, bet: RouletteBet) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'betting') return { ok: false, error: 'Şu an bahis alınmıyor.' };
        if (!this.isValidBet(bet)) return { ok: false, error: 'Geçersiz bahis.' };
        const p = r.players.find((pl) => pl.userId === userId);
        if (!p) return { ok: false };
        if (p.chips < bet.amount) return { ok: false, error: 'Yetersiz çip.' };

        p.chips -= bet.amount;
        p.bets.push({ ...bet });
        p.totalStaked += bet.amount;
        this.emitState(r);
        return { ok: true };
    }

    public undoBet(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'betting') return { ok: false };
        const p = r.players.find((pl) => pl.userId === userId);
        if (!p || p.bets.length === 0) return { ok: false };
        const last = p.bets.pop()!;
        p.chips += last.amount;
        p.totalStaked -= last.amount;
        this.emitState(r);
        return { ok: true };
    }

    public clearBets(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'betting') return { ok: false };
        const p = r.players.find((pl) => pl.userId === userId);
        if (!p) return { ok: false };
        p.chips += p.totalStaked;
        p.bets = [];
        p.totalStaked = 0;
        this.emitState(r);
        return { ok: true };
    }

    public repeatLastBets(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'betting') return { ok: false };
        const p = r.players.find((pl) => pl.userId === userId);
        if (!p || p.lastBets.length === 0) return { ok: false, error: 'Tekrarlanacak bahis yok.' };
        const sum = p.lastBets.reduce((a, b) => a + b.amount, 0);
        if (p.chips < sum) return { ok: false, error: 'Yetersiz çip.' };
        p.chips -= sum;
        p.bets.push(...p.lastBets.map((b) => ({ ...b })));
        p.totalStaked += sum;
        this.emitState(r);
        return { ok: true };
    }

    public rebuy(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase === 'spinning') return { ok: false };
        const p = r.players.find((pl) => pl.userId === userId);
        if (!p) return { ok: false };
        if (p.chips >= MIN_BET) return { ok: false, error: 'Bakiyeniz yeterli.' };
        p.chips = STARTING_CHIPS;
        this.emitState(r);
        return { ok: true };
    }

    private handleLeaveRoom(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean): void {
        const r = this.rooms.get(roomId);
        if (!r) return;
        r.viewers.delete(socketId);
        const p = r.players.find((pl) => pl.userId === userId);
        if (p) {
            if (isExplicitLeave && r.phase !== 'spinning') {
                r.players = r.players.filter((pl) => pl.userId !== userId);
            } else {
                p.disconnected = true;
            }
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
    }
}
