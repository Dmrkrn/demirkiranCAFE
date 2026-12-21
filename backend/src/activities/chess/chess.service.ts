import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Chess } from 'chess.js';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';

export type TimeControl = '3+0' | '5+0' | '10+0' | 'unlimited';
export type ChessColor = 'w' | 'b';

export interface SeatInfo {
    userId: string;
    displayName: string;
    disconnected: boolean;
}

interface ChessRoom {
    roomId: string;
    chess: Chess;
    phase: 'waiting' | 'playing' | 'ended';
    hostUserId: string | null;
    white: SeatInfo | null;
    black: SeatInfo | null;
    timeControl: TimeControl;
    whiteTimeMs: number;
    blackTimeMs: number;
    lastTickAt: number | null;
    resultText: string | null;
    winner: ChessColor | 'draw' | null;
    drawOfferBy: ChessColor | null;
    lastMove: { from: string; to: string } | null;
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    hostTracker: GameHostTracker;
    clockTimer: NodeJS.Timeout | null;
}

const TIME_MS: Record<TimeControl, number> = {
    '3+0': 3 * 60 * 1000,
    '5+0': 5 * 60 * 1000,
    '10+0': 10 * 60 * 1000,
    unlimited: 0,
};

@Injectable()
export class ChessService implements OnModuleInit, OnModuleDestroy {
    private readonly rooms = new Map<string, ChessRoom>();

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.registerStatusProvider('chess', (roomId) => {
            const r = this.rooms.get(roomId);
            if (!r) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            const count = (r.white ? 1 : 0) + (r.black ? 1 : 0);
            return {
                active: count > 0 || r.viewers.size > 0,
                participantCount: count,
                phaseLabel: r.phase === 'waiting' ? 'Bekleniyor' : r.phase === 'playing' ? 'Oynanıyor' : 'Bitti',
            };
        });
        this.activityRoomService.registerLeaveListener((roomId, socketId, userId, isExplicitLeave) => {
            this.handleLeaveRoom(roomId, socketId, userId, isExplicitLeave);
        });
    }

    onModuleDestroy(): void {
        for (const r of this.rooms.values()) {
            if (r.clockTimer) clearInterval(r.clockTimer);
        }
        this.rooms.clear();
    }

    private getOrCreate(roomId: string): ChessRoom {
        let r = this.rooms.get(roomId);
        if (!r) {
            r = {
                roomId,
                chess: new Chess(),
                phase: 'waiting',
                hostUserId: null,
                hostTracker: new GameHostTracker(),
                white: null,
                black: null,
                timeControl: '5+0',
                whiteTimeMs: TIME_MS['5+0'],
                blackTimeMs: TIME_MS['5+0'],
                lastTickAt: null,
                resultText: null,
                winner: null,
                drawOfferBy: null,
                lastMove: null,
                viewers: new Map(),
                clockTimer: null,
            };
            this.rooms.set(roomId, r);
        }
        return r;
    }

    private stopClock(r: ChessRoom): void {
        if (r.clockTimer) {
            clearInterval(r.clockTimer);
            r.clockTimer = null;
        }
        r.lastTickAt = null;
    }

    private applyClockElapsed(r: ChessRoom): void {
        if (r.phase !== 'playing' || r.timeControl === 'unlimited' || !r.lastTickAt) return;
        const now = Date.now();
        const elapsed = Math.max(0, now - r.lastTickAt);
        r.lastTickAt = now;
        if (r.chess.turn() === 'w') {
            r.whiteTimeMs = Math.max(0, r.whiteTimeMs - elapsed);
            if (r.whiteTimeMs === 0) {
                r.phase = 'ended';
                r.winner = 'b';
                r.resultText = 'Beyazın süresi doldu — Siyah kazandı!';
                this.stopClock(r);
            }
        } else {
            r.blackTimeMs = Math.max(0, r.blackTimeMs - elapsed);
            if (r.blackTimeMs === 0) {
                r.phase = 'ended';
                r.winner = 'w';
                r.resultText = 'Siyahın süresi doldu — Beyaz kazandı!';
                this.stopClock(r);
            }
        }
    }

    private startClock(r: ChessRoom): void {
        this.stopClock(r);
        if (r.timeControl === 'unlimited') return;
        r.lastTickAt = Date.now();
        r.clockTimer = setInterval(() => {
            if (!this.rooms.has(r.roomId) || r.phase !== 'playing') {
                this.stopClock(r);
                return;
            }
            const prevPhase = r.phase;
            this.applyClockElapsed(r);
            if (prevPhase !== r.phase) {
                this.emitState(r);
                this.activityRoomService.notifyOverviewChanged(r.roomId);
            }
        }, 1000);
    }

    private buildSnapshot(r: ChessRoom, forUserId: string) {
        const myColor: ChessColor | null =
            r.white?.userId === forUserId ? 'w' : r.black?.userId === forUserId ? 'b' : null;
        return {
            roomId: r.roomId,
            fen: r.chess.fen(),
            turn: r.chess.turn(),
            phase: r.phase,
            hostUserId: r.hostUserId,
            white: r.white,
            black: r.black,
            myColor,
            timeControl: r.timeControl,
            whiteTimeMs: r.whiteTimeMs,
            blackTimeMs: r.blackTimeMs,
            lastTickAt: r.lastTickAt,
            inCheck: r.chess.inCheck(),
            history: r.chess.history(),
            lastMove: r.lastMove,
            drawOfferBy: r.drawOfferBy,
            winner: r.winner,
            resultText: r.resultText,
        };
    }

    private refreshHost(r: ChessRoom): void {
        const activeUserIds: string[] = [];
        for (const v of r.viewers.values()) {
            if (v.socket.connected) activeUserIds.push(v.userId);
        }
        r.hostUserId = r.hostTracker.syncWithActiveUserIds(activeUserIds);
    }

    private emitState(r: ChessRoom): void {
        for (const v of r.viewers.values()) {
            if (v.socket.connected) {
                v.socket.emit('chess:state', this.buildSnapshot(r, v.userId));
            }
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const r = this.rooms.get(roomId);
        if (!r) return true;
        const seatedAlive = (r.white && !r.white.disconnected) || (r.black && !r.black.disconnected);
        if (r.viewers.size === 0 && !seatedAlive) {
            this.stopClock(r);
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

    public joinView(client: Socket, data?: any) {
        const { roomId, userId, displayName } = this.id(client, data);
        const r = this.getOrCreate(roomId);
        r.viewers.set(client.id, { socket: client, userId, displayName });
        r.hostTracker.join(userId);
        this.refreshHost(r);
        if (r.white && r.white.userId === userId) { r.white.disconnected = false; r.white.displayName = displayName; }
        if (r.black && r.black.userId === userId) { r.black.disconnected = false; r.black.displayName = displayName; }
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
        if (r.phase !== 'playing') {
            if (r.white?.userId === userId) r.white = null;
            if (r.black?.userId === userId) r.black = null;
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
        return { ok: true };
    }

    public sit(client: Socket, color: ChessColor) {
        const { roomId, userId, displayName } = this.id(client);
        const r = this.getOrCreate(roomId);
        if (r.phase === 'playing') return { ok: false, error: 'Oyun sürerken koltuk değiştirilemez.' };
        if (color === 'w' && r.white && r.white.userId !== userId) return { ok: false, error: 'Beyaz koltuk dolu.' };
        if (color === 'b' && r.black && r.black.userId !== userId) return { ok: false, error: 'Siyah koltuk dolu.' };
        if (r.white?.userId === userId) r.white = null;
        if (r.black?.userId === userId) r.black = null;
        const info: SeatInfo = { userId, displayName, disconnected: false };
        if (color === 'w') r.white = info;
        else r.black = info;
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    public stand(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase === 'playing') return { ok: false };
        if (r.white?.userId === userId) r.white = null;
        if (r.black?.userId === userId) r.black = null;
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    public swapSides(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase === 'playing') return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) return { ok: false, error: 'Sadece oda sahibi taraf değiştirebilir.' };
        const tmp = r.white;
        r.white = r.black;
        r.black = tmp;
        this.emitState(r);
        return { ok: true };
    }

    public setTimeControl(client: Socket, timeControl: TimeControl) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase === 'playing') return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) return { ok: false, error: 'Sadece oda sahibi süreyi değiştirebilir.' };
        if (!(timeControl in TIME_MS)) return { ok: false };
        r.timeControl = timeControl;
        r.whiteTimeMs = TIME_MS[timeControl];
        r.blackTimeMs = TIME_MS[timeControl];
        this.emitState(r);
        return { ok: true };
    }

    public startGame(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.getOrCreate(roomId);
        if (r.hostUserId && r.hostUserId !== userId) return { ok: false, error: 'Oyunu yalnızca oyuna ilk giren oyun sahibi başlatabilir.' };
        if (!r.white || !r.black) return { ok: false, error: 'Başlamak için Beyaz ve Siyah koltuklar dolmalı.' };
        r.chess.reset();
        r.phase = 'playing';
        r.whiteTimeMs = TIME_MS[r.timeControl];
        r.blackTimeMs = TIME_MS[r.timeControl];
        r.winner = null;
        r.resultText = null;
        r.drawOfferBy = null;
        r.lastMove = null;
        this.startClock(r);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    public makeMove(client: Socket, data: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'playing') return { ok: false, error: 'Aktif oyun yok.' };
        this.applyClockElapsed(r);
        if (r.phase !== 'playing') {
            this.emitState(r);
            return { ok: false, error: 'Süre doldu.' };
        }
        const turn = r.chess.turn();
        const actingUser = turn === 'w' ? r.white?.userId : r.black?.userId;
        if (actingUser !== userId) return { ok: false, error: 'Hamle sırası sizde değil.' };

        try {
            const move = r.chess.move({
                from: data.from,
                to: data.to,
                promotion: data.promotion || 'q',
            });
            if (!move) return { ok: false, error: 'Geçersiz hamle.' };
            r.lastMove = { from: move.from, to: move.to };
            r.drawOfferBy = null;

            if (r.chess.isCheckmate()) {
                r.phase = 'ended';
                r.winner = turn;
                r.resultText = `Şah Mat! ${turn === 'w' ? 'Beyaz' : 'Siyah'} kazandı!`;
                this.stopClock(r);
            } else if (r.chess.isStalemate()) {
                r.phase = 'ended';
                r.winner = 'draw';
                r.resultText = 'Pat — Berabere!';
                this.stopClock(r);
            } else if (r.chess.isDraw()) {
                r.phase = 'ended';
                r.winner = 'draw';
                r.resultText = 'Berabere!';
                this.stopClock(r);
            }
            this.emitState(r);
            if (r.phase !== 'playing') this.activityRoomService.notifyOverviewChanged(roomId);
            return { ok: true };
        } catch {
            return { ok: false, error: 'Geçersiz hamle.' };
        }
    }

    public resign(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'playing') return { ok: false };
        const color: ChessColor | null = r.white?.userId === userId ? 'w' : r.black?.userId === userId ? 'b' : null;
        if (!color) return { ok: false };
        r.phase = 'ended';
        r.winner = color === 'w' ? 'b' : 'w';
        r.resultText = `${color === 'w' ? 'Beyaz' : 'Siyah'} terk etti — ${r.winner === 'w' ? 'Beyaz' : 'Siyah'} kazandı!`;
        this.stopClock(r);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    public offerDraw(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'playing') return { ok: false };
        const color: ChessColor | null = r.white?.userId === userId ? 'w' : r.black?.userId === userId ? 'b' : null;
        if (!color) return { ok: false };
        r.drawOfferBy = color;
        this.emitState(r);
        return { ok: true };
    }

    public respondDraw(client: Socket, accept: boolean) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r || r.phase !== 'playing' || !r.drawOfferBy) return { ok: false };
        const color: ChessColor | null = r.white?.userId === userId ? 'w' : r.black?.userId === userId ? 'b' : null;
        if (!color || color === r.drawOfferBy) return { ok: false };
        if (accept) {
            r.phase = 'ended';
            r.winner = 'draw';
            r.resultText = 'Oyuncular beraberlikte anlaştı.';
            r.drawOfferBy = null;
            this.stopClock(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        } else {
            r.drawOfferBy = null;
        }
        this.emitState(r);
        return { ok: true };
    }

    public resetGame(client: Socket) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (r.hostUserId && r.hostUserId !== userId) return { ok: false, error: 'Sadece oda sahibi sıfırlayabilir.' };
        this.stopClock(r);
        r.chess.reset();
        r.phase = 'waiting';
        r.whiteTimeMs = TIME_MS[r.timeControl];
        r.blackTimeMs = TIME_MS[r.timeControl];
        r.winner = null;
        r.resultText = null;
        r.drawOfferBy = null;
        r.lastMove = null;
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(roomId);
        return { ok: true };
    }

    private handleLeaveRoom(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean): void {
        const r = this.rooms.get(roomId);
        if (!r) return;
        r.viewers.delete(socketId);
        if (r.white?.userId === userId) {
            if (isExplicitLeave && r.phase !== 'playing') r.white = null;
            else r.white.disconnected = true;
        }
        if (r.black?.userId === userId) {
            if (isExplicitLeave && r.phase !== 'playing') r.black = null;
            else r.black.disconnected = true;
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
    }
}
