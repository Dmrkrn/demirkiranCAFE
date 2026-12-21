import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomInt } from 'crypto';
import { Socket } from 'socket.io';
import { PokerEngine } from './engine/poker-engine';
import { decideBotAction } from './engine/bot-ai';
import { PokerActionType, PokerSettings } from './types';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';

interface ViewerEntry {
    socket: Socket;
    userId: string;
    displayName: string;
}

interface RoomSession {
    roomId: string;
    engine: PokerEngine;
    viewers: Map<string, ViewerEntry>;
    hostTracker: GameHostTracker;
    turnTimer: NodeJS.Timeout | null;
    botTimer: NodeJS.Timeout | null;
    nextHandTimer: NodeJS.Timeout | null;
}

export interface RoomActivityPayload {
    roomId: string;
    active: boolean;
    seatedCount: number;
    phase: string;
}

const ALLOWED_EMOJIS = new Set(['🔥', '😂', '👏', '😎', '💀', '🤑', '😱', '❤️', '👍', '🃏']);

@Injectable()
export class PokerService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(PokerService.name);
    private readonly rooms = new Map<string, RoomSession>();
    private roomActivityBroadcaster: ((roomId: string, payload: RoomActivityPayload) => void) | null = null;

    constructor(@Optional() private readonly activityRoomService?: ActivityRoomService) { }

    onModuleInit(): void {
        if (!this.activityRoomService) return;
        this.activityRoomService.registerStatusProvider('poker', (roomId) => {
            const session = this.rooms.get(roomId);
            if (!session) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            const count = session.engine.getSeatedCount();
            const active = count > 0 || session.viewers.size > 0;
            const phase = session.engine.getPhase();
            return {
                active,
                participantCount: count,
                phaseLabel: phase === 'waiting' ? 'Bekleniyor' : phase === 'showdown' ? 'Showdown' : 'Oynanıyor',
            };
        });
        this.activityRoomService.registerLeaveListener((roomId, socketId, userId, isExplicitLeave) => {
            this.handleClientLeftRoom(socketId, userId, roomId, isExplicitLeave);
        });
    }

    public setRoomActivityBroadcaster(fn: (roomId: string, payload: RoomActivityPayload) => void): void {
        this.roomActivityBroadcaster = fn;
    }

    onModuleDestroy(): void {
        for (const session of this.rooms.values()) {
            this.clearTimers(session);
        }
        this.rooms.clear();
    }

    private getOrCreateRoom(roomId: string): RoomSession {
        let session = this.rooms.get(roomId);
        if (!session) {
            const engine = new PokerEngine(roomId);
            session = {
                roomId,
                engine,
                viewers: new Map(),
                hostTracker: new GameHostTracker(),
                turnTimer: null,
                botTimer: null,
                nextHandTimer: null,
            };
            this.rooms.set(roomId, session);
            this.logger.log(`🃏 Yeni poker masası oluşturuldu: ${roomId}`);
        }
        return session;
    }

    private clearTimers(session: RoomSession): void {
        if (session.turnTimer) {
            clearTimeout(session.turnTimer);
            session.turnTimer = null;
        }
        if (session.botTimer) {
            clearTimeout(session.botTimer);
            session.botTimer = null;
        }
        if (session.nextHandTimer) {
            clearTimeout(session.nextHandTimer);
            session.nextHandTimer = null;
        }
    }

    private broadcastRoomActivity(roomId: string): void {
        if (this.roomActivityBroadcaster) {
            this.roomActivityBroadcaster(roomId, this.getRoomStatus(roomId));
        }
        this.activityRoomService?.notifyOverviewChanged(roomId);
    }

    public getRoomStatus(roomId: string): RoomActivityPayload {
        const session = this.rooms.get(roomId);
        if (!session) {
            return { roomId, active: false, seatedCount: 0, phase: 'waiting' };
        }
        const seatedCount = session.engine.getSeatedCount();
        const active = seatedCount > 0 || session.viewers.size > 0;
        return {
            roomId,
            active,
            seatedCount,
            phase: session.engine.getPhase(),
        };
    }

    private emitState(session: RoomSession): void {
        for (const viewer of session.viewers.values()) {
            try {
                if (viewer.socket.connected) {
                    const snapshot = session.engine.getClientSnapshot(viewer.userId);
                    viewer.socket.emit('poker:state', snapshot);
                }
            } catch (err) {
                this.logger.warn(`State gönderim hatası (${viewer.socket.id}): ${err}`);
            }
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const session = this.rooms.get(roomId);
        if (!session) return true;
        if (session.viewers.size === 0 && session.engine.getConnectedHumanSeatedCount() === 0) {
            this.clearTimers(session);
            this.rooms.delete(roomId);
            this.logger.log(`🧹 Boş poker masası temizlendi: ${roomId}`);
            this.broadcastRoomActivity(roomId);
            return true;
        }
        return false;
    }

    private scheduleTimers(session: RoomSession): void {
        this.clearTimers(session);
        const engine = session.engine;

        if (engine.hasActiveHand()) {
            const actingSeat = engine.getActingSeat();
            if (actingSeat === null) return;
            const seat = engine.getSeat(actingSeat);
            if (!seat) return;

            if (seat.isBot) {
                const delayMs = 950 + randomInt(950);
                session.botTimer = setTimeout(() => {
                    session.botTimer = null;
                    if (!this.rooms.has(session.roomId)) return;
                    if (engine.getActingSeat() !== actingSeat) return;
                    const decision = decideBotAction(engine, actingSeat);
                    engine.applyAction(actingSeat, decision.action, decision.amount);
                    this.syncRoomAfterChange(session);
                }, delayMs);
                return;
            }

            const deadline = engine.getTurnDeadline();
            const remainingMs = deadline ? Math.max(250, deadline - Date.now()) : engine.getSettings().turnSeconds * 1000;
            session.turnTimer = setTimeout(() => {
                session.turnTimer = null;
                if (!this.rooms.has(session.roomId)) return;
                if (engine.getActingSeat() !== actingSeat) return;
                engine.handleTimeout();
                this.syncRoomAfterChange(session);
            }, remainingMs);
            return;
        }

        if (engine.canStartHand()) {
            const delayMs = engine.getPhase() === 'showdown' ? 4000 : 1200;
            engine.setNextHandAt(Date.now() + delayMs);
            session.nextHandTimer = setTimeout(() => {
                session.nextHandTimer = null;
                if (!this.rooms.has(session.roomId)) return;
                if (!engine.canStartHand()) {
                    this.syncRoomAfterChange(session);
                    return;
                }
                engine.startHand();
                this.syncRoomAfterChange(session);
            }, delayMs);
        } else {
            engine.setNextHandAt(null);
        }
    }

    private refreshHost(session: RoomSession): boolean {
        const prevHost = session.engine.getHostUserId();
        const activeUserIds: string[] = [];
        for (const v of session.viewers.values()) {
            if (v.socket.connected) activeUserIds.push(v.userId);
        }
        const nextHost = session.hostTracker.syncWithActiveUserIds(activeUserIds);
        session.engine.setExternalHost(nextHost);
        return prevHost !== nextHost;
    }

    private syncRoomAfterChange(session: RoomSession): void {
        if (this.cleanupIfEmpty(session.roomId)) return;
        this.refreshHost(session);
        this.scheduleTimers(session);
        this.emitState(session);
        this.broadcastRoomActivity(session.roomId);
    }

    private getIdentity(client: Socket, fallback?: { roomId?: string; userId?: string; displayName?: string }) {
        const roomId: string = (client as any).roomId || fallback?.roomId || 'main';
        const userId: string = (client as any).deviceId || fallback?.userId || client.id;
        const displayName: string = (client as any).username || fallback?.displayName || 'Oyuncu';
        return { roomId, userId, displayName };
    }

    public joinView(client: Socket, data?: { roomId?: string; userId?: string; displayName?: string }) {
        const { roomId, userId, displayName } = this.getIdentity(client, data);
        const session = this.getOrCreateRoom(roomId);

        // Aynı userId'nin eski soketi viewer listesinde kaldıysa güncelle
        for (const [sid, entry] of session.viewers.entries()) {
            if (entry.userId === userId && sid !== client.id) {
                session.viewers.delete(sid);
            }
        }
        session.viewers.set(client.id, { socket: client, userId, displayName });
        session.hostTracker.join(userId);
        const hostChanged = this.refreshHost(session);

        // Reconnect: koltuk sahibi aynı userId ise hemen geri bağla
        const rec = session.engine.reconnectPlayer(userId, displayName);
        if (rec.reconnected) {
            this.logger.log(`🔄 Poker koltuğu geri yüklendi: ${displayName} @ ${roomId} (koltuk ${rec.seatIndex})`);
        }

        // Eğer zaten el yoksa ve 2+ uygun oyuncu varsa hemen sayaç başlat
        if (!session.engine.hasActiveHand() && !session.nextHandTimer && session.engine.canStartHand()) {
            this.scheduleTimers(session);
        }

        const snapshot = session.engine.getClientSnapshot(userId);
        client.emit('poker:state', snapshot);
        if (rec.reconnected || hostChanged) {
            this.emitState(session);
        }
        this.broadcastRoomActivity(roomId);
        return { ok: true, snapshot };
    }

    public leaveView(client: Socket) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: true };

        session.viewers.delete(client.id);
        // Aktiviteden çıkınca koltuktan kalksın (masada asılı kalmasın)
        session.engine.standPlayer(userId);
        this.syncRoomAfterChange(session);
        return { ok: true };
    }

    public sit(client: Socket, seatIndex?: number) {
        const { roomId, userId, displayName } = this.getIdentity(client);
        const session = this.getOrCreateRoom(roomId);
        if (!session.viewers.has(client.id)) {
            session.viewers.set(client.id, { socket: client, userId, displayName });
        }
        session.hostTracker.join(userId);
        this.refreshHost(session);
        const res = session.engine.seatPlayer(userId, displayName, seatIndex);
        if (!res.ok) return res;

        this.syncRoomAfterChange(session);
        return res;
    }

    public stand(client: Socket) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false, error: 'Masa bulunamadı.' };

        const res = session.engine.standPlayer(userId);
        this.syncRoomAfterChange(session);
        return res;
    }

    public action(client: Socket, data: { action: PokerActionType; amount?: number }) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false, error: 'Masa bulunamadı.' };

        const seatIdx = session.engine.findSeatIndexByUserId(userId);
        if (seatIdx < 0) return { ok: false, error: 'Önce masaya oturun.' };

        const res = session.engine.applyAction(seatIdx, data.action, data.amount);
        if (!res.ok) return res;

        this.syncRoomAfterChange(session);
        return res;
    }

    public showCards(client: Socket) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false };

        const seatIdx = session.engine.findSeatIndexByUserId(userId);
        if (seatIdx < 0) return { ok: false };

        const revealed = session.engine.revealWinnerCards(seatIdx);
        if (revealed) {
            this.emitState(session);
        }
        return { ok: revealed };
    }

    public rebuy(client: Socket, amount?: number) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false, error: 'Masa bulunamadı.' };

        const res = session.engine.rebuy(userId, amount);
        if (!res.ok) return res;

        this.syncRoomAfterChange(session);
        return res;
    }

    public updateSettings(client: Socket, patch: Partial<PokerSettings>) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false, error: 'Masa bulunamadı.' };

        const res = session.engine.updateSettings(userId, patch);
        if (!res.ok) return res;

        this.emitState(session);
        return res;
    }

    public startGame(client: Socket) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false, error: 'Masa bulunamadı.' };

        const effectiveHost = session.engine.getHostUserId();
        if (effectiveHost && effectiveHost !== userId) {
            return { ok: false, error: 'Oyunu yalnızca oyuna ilk giren oyun sahibi başlatabilir.' };
        }
        if (session.engine.getEligibleSeatsForNextHand().length < 2) {
            return { ok: false, error: 'Başlamak için en az 2 oyuncu veya bot gerekli.' };
        }
        session.engine.setGameStarted(true);
        const res = session.engine.startHand();
        if (!res.ok) {
            session.engine.setGameStarted(false);
            return res;
        }
        this.syncRoomAfterChange(session);
        return { ok: true };
    }

    public addBot(client: Socket) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.getOrCreateRoom(roomId);
        const hostId = session.engine.getHostUserId();
        if (hostId && hostId !== userId) {
            return { ok: false, error: 'Bot ekleme yetkisi masa sahibindedir.' };
        }
        const res = session.engine.addBot();
        if (!res.ok) return res;

        this.syncRoomAfterChange(session);
        return res;
    }

    public removeBot(client: Socket, seatIndex?: number) {
        const { roomId, userId } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false, error: 'Masa bulunamadı.' };
        const hostId = session.engine.getHostUserId();
        if (hostId && hostId !== userId) {
            return { ok: false, error: 'Bot kaldırma yetkisi masa sahibindedir.' };
        }
        const res = session.engine.removeBot(seatIndex);
        if (!res.ok) return res;

        this.syncRoomAfterChange(session);
        return res;
    }

    public sendEmoji(client: Socket, emoji: string) {
        if (!ALLOWED_EMOJIS.has(emoji)) return { ok: false };
        const { roomId, userId, displayName } = this.getIdentity(client);
        const session = this.rooms.get(roomId);
        if (!session) return { ok: false };

        const seatIndex = session.engine.findSeatIndexByUserId(userId);
        const payload = {
            id: `${Date.now()}-${randomInt(10000)}`,
            seatIndex: seatIndex >= 0 ? seatIndex : null,
            userId,
            displayName,
            emoji,
        };
        for (const viewer of session.viewers.values()) {
            if (viewer.socket.connected) {
                viewer.socket.emit('poker:emoji', payload);
            }
        }
        return { ok: true };
    }

    public handleClientLeftRoom(socketId: string, userId: string | undefined, roomId: string | undefined, isExplicitLeave: boolean): void {
        const targetRoomIds = roomId ? [roomId] : Array.from(this.rooms.keys());

        for (const rid of targetRoomIds) {
            const session = this.rooms.get(rid);
            if (!session) continue;

            const viewer = session.viewers.get(socketId);
            const resolvedUserId = userId || viewer?.userId || socketId;
            const hadViewer = session.viewers.delete(socketId);
            const seatIdx = session.engine.findSeatIndexByUserId(resolvedUserId);

            if (seatIdx >= 0) {
                if (isExplicitLeave) {
                    session.engine.standPlayer(resolvedUserId);
                } else {
                    session.engine.markDisconnected(resolvedUserId);
                }
                this.syncRoomAfterChange(session);
            } else if (hadViewer) {
                if (!this.cleanupIfEmpty(rid)) {
                    const changed = this.refreshHost(session);
                    if (changed) this.emitState(session);
                    this.broadcastRoomActivity(rid);
                }
            }
        }
    }
}
