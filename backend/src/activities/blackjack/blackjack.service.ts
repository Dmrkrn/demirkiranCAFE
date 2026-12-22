import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';
import { BlackjackEngine } from './blackjack-engine';
import { BlackjackActionType } from './blackjack.types';

interface BjRoomSession {
    roomId: string;
    engine: BlackjackEngine;
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    hostTracker: GameHostTracker;
    timer: NodeJS.Timeout | null;
}

@Injectable()
export class BlackjackService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(BlackjackService.name);
    private readonly rooms = new Map<string, BjRoomSession>();

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.registerStatusProvider('blackjack', (roomId) => {
            const session = this.rooms.get(roomId);
            if (!session) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            const count = session.engine.getSeatedCount();
            const phase = session.engine.getPhase();
            return {
                active: count > 0 || session.viewers.size > 0,
                participantCount: count,
                phaseLabel:
                    phase === 'waiting' ? 'Bekleniyor'
                        : phase === 'betting' ? 'Bahis'
                            : phase === 'playing' ? 'Oynanıyor'
                                : 'Sonuç',
            };
        });
        this.activityRoomService.registerLeaveListener((roomId, socketId, userId, isExplicitLeave) => {
            this.handleLeaveRoom(roomId, socketId, userId, isExplicitLeave);
        });
    }

    onModuleDestroy(): void {
        for (const s of this.rooms.values()) {
            if (s.timer) clearTimeout(s.timer);
        }
        this.rooms.clear();
    }

    private getOrCreate(roomId: string): BjRoomSession {
        let s = this.rooms.get(roomId);
        if (!s) {
            const engine = new BlackjackEngine(roomId);
            s = { roomId, engine, viewers: new Map(), hostTracker: new GameHostTracker(), timer: null };
            this.rooms.set(roomId, s);
        }
        return s;
    }

    private clearTimer(s: BjRoomSession): void {
        if (s.timer) {
            clearTimeout(s.timer);
            s.timer = null;
        }
    }

    private emitState(s: BjRoomSession): void {
        for (const v of s.viewers.values()) {
            if (v.socket.connected) {
                v.socket.emit('blackjack:state', s.engine.getSnapshot(v.userId));
            }
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const s = this.rooms.get(roomId);
        if (!s) return true;
        if (s.viewers.size === 0 && s.engine.getConnectedHumanCount() === 0) {
            this.clearTimer(s);
            this.rooms.delete(roomId);
            this.activityRoomService.notifyOverviewChanged(roomId);
            return true;
        }
        return false;
    }

    private schedule(s: BjRoomSession): void {
        this.clearTimer(s);
        const phase = s.engine.getPhase();

        if (phase === 'betting') {
            const wait = Math.max(300, (s.engine.getPhaseDeadline() || Date.now() + 15000) - Date.now());
            s.timer = setTimeout(() => {
                s.timer = null;
                if (!this.rooms.has(s.roomId)) return;
                s.engine.dealRound();
                this.sync(s);
            }, wait);
        } else if (phase === 'playing') {
            const acting = s.engine.getActingSeat();
            if (acting === null) return;
            const seat = s.engine.getSeat(acting);
            if (seat?.isBot) {
                s.timer = setTimeout(() => {
                    s.timer = null;
                    if (!this.rooms.has(s.roomId)) return;
                    const act = s.engine.decideBotAction();
                    s.engine.applyAction(acting, act);
                    this.sync(s);
                }, 900);
            } else {
                const wait = Math.max(300, (s.engine.getPhaseDeadline() || Date.now() + 20000) - Date.now());
                s.timer = setTimeout(() => {
                    s.timer = null;
                    if (!this.rooms.has(s.roomId)) return;
                    s.engine.handleTurnTimeout();
                    this.sync(s);
                }, wait);
            }
        } else if (phase === 'settlement') {
            s.timer = setTimeout(() => {
                s.timer = null;
                if (!this.rooms.has(s.roomId)) return;
                if (s.engine.getSeatedCount() > 0) {
                    s.engine.startBettingPhase();
                } else {
                    s.engine.resetToWaiting();
                }
                this.sync(s);
            }, 4500);
        }
    }

    private refreshHost(s: BjRoomSession): boolean {
        const prevHost = s.hostTracker.getHostUserId();
        const activeUserIds: string[] = [];
        for (const v of s.viewers.values()) {
            if (v.socket.connected) activeUserIds.push(v.userId);
        }
        const nextHost = s.hostTracker.syncWithActiveUserIds(activeUserIds);
        s.engine.setHostUserId(nextHost);
        return prevHost !== nextHost;
    }

    private sync(s: BjRoomSession): void {
        if (this.cleanupIfEmpty(s.roomId)) return;
        this.refreshHost(s);
        this.schedule(s);
        this.emitState(s);
        this.activityRoomService.notifyOverviewChanged(s.roomId);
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
        const s = this.getOrCreate(roomId);
        s.viewers.set(client.id, { socket: client, userId, displayName });
        s.hostTracker.join(userId);
        const hostChanged = this.refreshHost(s);
        s.engine.reconnect(userId, displayName);
        const snapshot = s.engine.getSnapshot(userId);
        client.emit('blackjack:state', snapshot);
        if (hostChanged) this.emitState(s);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true, snapshot };
    }

    public leaveView(client: Socket) {
        const { roomId, userId } = this.id(client);
        const s = this.rooms.get(roomId);
        if (!s) return { ok: true };
        s.viewers.delete(client.id);
        s.engine.stand(userId);
        this.sync(s);
        return { ok: true };
    }

    public sit(client: Socket, seatIndex?: number) {
        const { roomId, userId, displayName } = this.id(client);
        const s = this.getOrCreate(roomId);
        s.viewers.set(client.id, { socket: client, userId, displayName });
        s.hostTracker.join(userId);
        this.refreshHost(s);
        const res = s.engine.sit(userId, displayName, seatIndex);
        if (!res.ok) return res;
        this.sync(s);
        return res;
    }

    public stand(client: Socket) {
        const { roomId, userId } = this.id(client);
        const s = this.rooms.get(roomId);
        if (!s) return { ok: false };
        const res = s.engine.stand(userId);
        this.sync(s);
        return res;
    }

    public startGame(client: Socket) {
        const { roomId, userId } = this.id(client);
        const s = this.getOrCreate(roomId);
        const hostId = s.hostTracker.getHostUserId();
        if (hostId && hostId !== userId) {
            return { ok: false, error: 'Oyunu yalnızca oyuna ilk giren oyun sahibi başlatabilir.' };
        }
        const res = s.engine.startBettingPhase();
        if (!res.ok) return res;
        this.sync(s);
        return res;
    }

    public placeBet(
        client: Socket,
        amount: number,
        lock = false,
        sideBets?: { perfectPairs?: number; twentyOnePlusThree?: number },
    ) {
        const { roomId, userId } = this.id(client);
        const s = this.rooms.get(roomId);
        if (!s) return { ok: false, error: 'Masa bulunamadı.' };
        const res = s.engine.setBet(userId, amount, lock, sideBets);
        if (!res.ok) return res;
        if (res.allLocked) {
            s.engine.dealRound();
        }
        this.sync(s);
        return res;
    }

    public action(client: Socket, action: BlackjackActionType) {
        const { roomId, userId } = this.id(client);
        const s = this.rooms.get(roomId);
        if (!s) return { ok: false, error: 'Masa bulunamadı.' };
        const seatIdx = s.engine.findSeatIndex(userId);
        if (seatIdx < 0) return { ok: false, error: 'Önce masaya oturun.' };
        const res = s.engine.applyAction(seatIdx, action);
        if (!res.ok) return res;
        this.sync(s);
        return res;
    }

    public rebuy(client: Socket) {
        const { roomId, userId } = this.id(client);
        const s = this.rooms.get(roomId);
        if (!s) return { ok: false };
        const res = s.engine.rebuy(userId);
        if (!res.ok) return res;
        this.sync(s);
        return res;
    }

    public addBot(client: Socket) {
        const { roomId, userId } = this.id(client);
        const s = this.getOrCreate(roomId);
        const hostId = s.hostTracker.getHostUserId();
        if (hostId && hostId !== userId) {
            return { ok: false, error: 'Bot ekleme yetkisi oyun sahibindedir.' };
        }
        const res = s.engine.addBot();
        if (!res.ok) return res;
        this.sync(s);
        return res;
    }

    public removeBot(client: Socket) {
        const { roomId, userId } = this.id(client);
        const s = this.rooms.get(roomId);
        if (!s) return { ok: false };
        const hostId = s.hostTracker.getHostUserId();
        if (hostId && hostId !== userId) {
            return { ok: false, error: 'Bot kaldırma yetkisi oyun sahibindedir.' };
        }
        const res = s.engine.removeBot();
        this.sync(s);
        return res;
    }

    private handleLeaveRoom(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean): void {
        const s = this.rooms.get(roomId);
        if (!s) return;
        s.viewers.delete(socketId);
        if (s.engine.findSeatIndex(userId) >= 0) {
            if (isExplicitLeave) s.engine.stand(userId);
            else s.engine.markDisconnected(userId);
        }
        this.sync(s);
    }
}
