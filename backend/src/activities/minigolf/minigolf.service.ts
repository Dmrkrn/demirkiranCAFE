import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';
import { GOLF_COURSES, GolfCourse } from './courses';
import { simulateGolfShot } from './golf-physics';

const BALL_COLORS = ['#f97316', '#38bdf8', '#facc15', '#ec4899', '#a78bfa', '#4ade80', '#fb7185', '#e2e8f0'];
const MAX_STROKES = 8;

export interface GolfPlayer {
    userId: string;
    displayName: string;
    color: string;
    x: number;
    y: number;
    holed: boolean;
    holeStrokes: number;
    scores: number[]; // her delik için vuruş sayısı
    totalStrokes: number;
    disconnected: boolean;
}

interface GolfRoom {
    roomId: string;
    phase: 'lobby' | 'playing' | 'hole_summary' | 'finished';
    hostUserId: string | null;
    holeIndex: number;
    players: GolfPlayer[];
    actingUserId: string | null;
    turnDeadline: number | null;
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    hostTracker: GameHostTracker;
    timer: NodeJS.Timeout | null;
}

@Injectable()
export class MiniGolfService implements OnModuleInit, OnModuleDestroy {
    private readonly rooms = new Map<string, GolfRoom>();

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.registerStatusProvider('minigolf', (roomId) => {
            const r = this.rooms.get(roomId);
            if (!r) return { active: false, participantCount: 0, phaseLabel: 'Hazır' };
            return {
                active: r.players.length > 0 || r.viewers.size > 0,
                participantCount: r.players.length,
                phaseLabel: r.phase === 'lobby' ? 'Lobi' : r.phase === 'playing' ? `Delik ${r.holeIndex + 1}/9` : 'Bitti',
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

    private getOrCreate(roomId: string): GolfRoom {
        let r = this.rooms.get(roomId);
        if (!r) {
            r = {
                roomId,
                phase: 'lobby',
                hostUserId: null,
                hostTracker: new GameHostTracker(),
                holeIndex: 0,
                players: [],
                actingUserId: null,
                turnDeadline: null,
                viewers: new Map(),
                timer: null,
            };
            this.rooms.set(roomId, r);
        }
        return r;
    }

    private clearTimer(r: GolfRoom): void {
        if (r.timer) {
            clearTimeout(r.timer);
            r.timer = null;
        }
    }

    private getCourse(r: GolfRoom): GolfCourse {
        return GOLF_COURSES[r.holeIndex] || GOLF_COURSES[0];
    }

    private buildSnapshot(r: GolfRoom) {
        return {
            roomId: r.roomId,
            phase: r.phase,
            hostUserId: r.hostUserId,
            holeIndex: r.holeIndex,
            totalHoles: GOLF_COURSES.length,
            course: this.getCourse(r),
            players: r.players.map((p) => ({ ...p, scores: [...p.scores] })),
            actingUserId: r.actingUserId,
            turnDeadline: r.turnDeadline,
        };
    }

    private refreshHost(r: GolfRoom): void {
        const activeUserIds: string[] = [];
        for (const v of r.viewers.values()) {
            if (v.socket.connected) activeUserIds.push(v.userId);
        }
        r.hostUserId = r.hostTracker.syncWithActiveUserIds(activeUserIds);
    }

    private emitState(r: GolfRoom): void {
        const snap = this.buildSnapshot(r);
        for (const v of r.viewers.values()) {
            if (v.socket.connected) v.socket.emit('minigolf:state', snap);
        }
    }

    private emitShotAnim(r: GolfRoom, payload: any): void {
        for (const v of r.viewers.values()) {
            if (v.socket.connected) v.socket.emit('minigolf:shot-anim', payload);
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

    private scheduleTurnTimer(r: GolfRoom): void {
        this.clearTimer(r);
        if (r.phase !== 'playing' || !r.actingUserId) return;
        const currentUserId = r.actingUserId;
        r.turnDeadline = Date.now() + 22000;
        r.timer = setTimeout(() => {
            r.timer = null;
            if (!this.rooms.has(r.roomId) || r.actingUserId !== currentUserId) return;
            const course = this.getCourse(r);
            const p = r.players.find((pl) => pl.userId === currentUserId);
            if (!p) return;
            const angle = Math.atan2(course.cup.y - p.y, course.cup.x - p.x);
            this.executeShot(r, currentUserId, angle, 0.32);
        }, 22000);
    }

    private startHole(r: GolfRoom, index: number): void {
        this.clearTimer(r);
        r.holeIndex = index;
        const course = this.getCourse(r);
        r.phase = 'playing';
        for (const p of r.players) {
            p.x = course.start.x;
            p.y = course.start.y;
            p.holed = false;
            p.holeStrokes = 0;
        }
        const first = r.players.find((p) => !p.disconnected) || r.players[0];
        r.actingUserId = first ? first.userId : null;
        this.scheduleTurnTimer(r);
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private advanceTurn(r: GolfRoom, lastUserId: string): void {
        const remaining = r.players.filter((p) => !p.holed && !p.disconnected);
        if (remaining.length === 0) {
            this.clearTimer(r);
            for (const p of r.players) {
                p.scores[r.holeIndex] = p.holeStrokes;
                p.totalStrokes = p.scores.reduce((acc, v) => acc + (v || 0), 0);
            }
            if (r.holeIndex + 1 >= GOLF_COURSES.length) {
                r.phase = 'finished';
                r.actingUserId = null;
                r.turnDeadline = null;
            } else {
                r.phase = 'hole_summary';
                r.actingUserId = null;
                r.turnDeadline = Date.now() + 3500;
                r.timer = setTimeout(() => {
                    r.timer = null;
                    if (!this.rooms.has(r.roomId)) return;
                    this.startHole(r, r.holeIndex + 1);
                }, 3500);
            }
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(r.roomId);
            return;
        }

        const startIdx = r.players.findIndex((p) => p.userId === lastUserId);
        let nextPlayer = remaining[0];
        for (let offset = 1; offset <= r.players.length; offset++) {
            const candidate = r.players[(startIdx + offset + r.players.length) % r.players.length];
            if (candidate && !candidate.holed && !candidate.disconnected) {
                nextPlayer = candidate;
                break;
            }
        }
        r.actingUserId = nextPlayer.userId;
        this.scheduleTurnTimer(r);
        this.emitState(r);
    }

    private executeShot(r: GolfRoom, userId: string, angle: number, power: number) {
        if (r.phase !== 'playing' || r.actingUserId !== userId) {
            return { ok: false, error: 'Sıra sizde değil.' };
        }
        const player = r.players.find((p) => p.userId === userId);
        if (!player || player.holed) return { ok: false, error: 'Vuruş yapılamaz.' };

        const course = this.getCourse(r);
        const sim = simulateGolfShot(course, player.x, player.y, angle, power);
        player.holeStrokes += sim.splashed ? 2 : 1;
        player.x = sim.finalPos.x;
        player.y = sim.finalPos.y;
        if (sim.holed || player.holeStrokes >= MAX_STROKES) {
            player.holed = true;
            player.scores[r.holeIndex] = Math.min(MAX_STROKES, player.holeStrokes);
            player.totalStrokes = player.scores.reduce((acc, v) => acc + (v || 0), 0);
        }

        this.emitShotAnim(r, {
            playerId: userId,
            color: player.color,
            points: sim.points,
            holed: sim.holed,
            splashed: sim.splashed,
            bounced: sim.bounced,
            boosted: sim.boosted,
        });

        this.advanceTurn(r, userId);
        return { ok: true };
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
        } else if (r.phase === 'lobby' && r.players.length < 8) {
            r.players.push({
                userId,
                displayName,
                color: BALL_COLORS[r.players.length % BALL_COLORS.length],
                x: GOLF_COURSES[0].start.x,
                y: GOLF_COURSES[0].start.y,
                holed: false,
                holeStrokes: 0,
                scores: [],
                totalStrokes: 0,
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
        r.players = r.players.filter((p) => p.userId !== userId);
        if (r.actingUserId === userId && r.phase === 'playing') {
            this.advanceTurn(r, userId);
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
        if (r.hostUserId && r.hostUserId !== userId) return { ok: false, error: 'Oyunu yalnızca oyuna ilk giren oyun sahibi başlatabilir.' };
        if (r.players.length === 0) return { ok: false, error: 'En az 1 oyuncu gerekli.' };
        for (const p of r.players) {
            p.scores = [];
            p.totalStrokes = 0;
        }
        this.startHole(r, 0);
        return { ok: true };
    }

    public shoot(client: Socket, data: { angle: number; power: number }) {
        const { roomId, userId } = this.id(client);
        const r = this.rooms.get(roomId);
        if (!r) return { ok: false };
        if (!Number.isFinite(data?.angle) || !Number.isFinite(data?.power)) return { ok: false, error: 'Geçersiz vuruş.' };
        return this.executeShot(r, userId, data.angle, data.power);
    }

    private handleLeaveRoom(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean): void {
        const r = this.rooms.get(roomId);
        if (!r) return;
        r.viewers.delete(socketId);
        const p = r.players.find((pl) => pl.userId === userId);
        if (p) {
            if (isExplicitLeave) {
                r.players = r.players.filter((pl) => pl.userId !== userId);
            } else {
                p.disconnected = true;
            }
            if (r.actingUserId === userId && r.phase === 'playing') {
                this.advanceTurn(r, userId);
            }
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
    }
}
