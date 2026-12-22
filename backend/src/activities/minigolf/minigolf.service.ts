import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Socket } from 'socket.io';
import { ActivityRoomService } from '../shared/activity-room.service';
import { GameHostTracker } from '../shared/game-host-tracker';
import { GOLF_COURSES, getSpawnPos, GolfCourse } from './courses';
import { MAX_SPEED, PhysicsEvent, SimBall, stepMultiBallPhysics } from './golf-physics';

const BALL_COLORS = ['#f97316', '#38bdf8', '#facc15', '#ec4899', '#a78bfa', '#4ade80', '#fb7185', '#f8fafc'];
const MAX_STROKES = 10;
const HOLE_DURATION_MS = 65000;
const RUSH_REMAINING_MS = 15000;

export interface GolfPlayer extends SimBall {
    displayName: string;
    color: string;
    scores: number[];
    totalStrokes: number;
}

interface GolfRoom {
    roomId: string;
    phase: 'lobby' | 'playing' | 'hole_summary' | 'finished';
    hostUserId: string | null;
    hostTracker: GameHostTracker;
    holeIndex: number;
    holeStartedAt: number;
    holeDeadline: number | null;
    rushTriggered: boolean;
    players: GolfPlayer[];
    viewers: Map<string, { socket: Socket; userId: string; displayName: string }>;
    physicsInterval: NodeJS.Timeout | null;
    phaseTimer: NodeJS.Timeout | null;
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
            this.stopTimers(r);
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
                holeStartedAt: Date.now(),
                holeDeadline: null,
                rushTriggered: false,
                players: [],
                viewers: new Map(),
                physicsInterval: null,
                phaseTimer: null,
            };
            this.rooms.set(roomId, r);
        }
        return r;
    }

    private stopTimers(r: GolfRoom): void {
        if (r.physicsInterval) {
            clearInterval(r.physicsInterval);
            r.physicsInterval = null;
        }
        if (r.phaseTimer) {
            clearTimeout(r.phaseTimer);
            r.phaseTimer = null;
        }
    }

    private refreshHost(r: GolfRoom): void {
        const activeUserIds: string[] = [];
        for (const v of r.viewers.values()) {
            if (v.socket.connected) activeUserIds.push(v.userId);
        }
        r.hostUserId = r.hostTracker.syncWithActiveUserIds(activeUserIds);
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
            elapsedMs: Date.now() - r.holeStartedAt,
            holeDeadline: r.holeDeadline,
            rushTriggered: r.rushTriggered,
            players: r.players.map((p) => ({
                userId: p.userId,
                displayName: p.displayName,
                color: p.color,
                x: Math.round(p.x * 10) / 10,
                y: Math.round(p.y * 10) / 10,
                vx: Math.round(p.vx * 10) / 10,
                vy: Math.round(p.vy * 10) / 10,
                holed: p.holed,
                holeStrokes: p.holeStrokes,
                scores: [...p.scores],
                totalStrokes: p.totalStrokes,
                disconnected: p.disconnected,
            })),
        };
    }

    private emitState(r: GolfRoom): void {
        const snap = this.buildSnapshot(r);
        for (const v of r.viewers.values()) {
            if (v.socket.connected) v.socket.emit('minigolf:state', snap);
        }
    }

    private emitTick(r: GolfRoom, events: PhysicsEvent[]): void {
        const payload = {
            elapsedMs: Date.now() - r.holeStartedAt,
            holeDeadline: r.holeDeadline,
            rushTriggered: r.rushTriggered,
            players: r.players.map((p) => ({
                userId: p.userId,
                x: Math.round(p.x * 10) / 10,
                y: Math.round(p.y * 10) / 10,
                vx: Math.round(p.vx * 10) / 10,
                vy: Math.round(p.vy * 10) / 10,
                holed: p.holed,
                holeStrokes: p.holeStrokes,
            })),
            events,
        };
        for (const v of r.viewers.values()) {
            if (v.socket.connected) v.socket.emit('minigolf:tick', payload);
        }
    }

    private cleanupIfEmpty(roomId: string): boolean {
        const r = this.rooms.get(roomId);
        if (!r) return true;
        const alive = r.players.some((p) => !p.disconnected);
        if (r.viewers.size === 0 && !alive) {
            this.stopTimers(r);
            this.rooms.delete(roomId);
            this.activityRoomService.notifyOverviewChanged(roomId);
            return true;
        }
        return false;
    }

    private finishHole(r: GolfRoom): void {
        this.stopTimers(r);
        const course = this.getCourse(r);
        for (const p of r.players) {
            if (!p.holed) {
                p.scores[r.holeIndex] = Math.min(MAX_STROKES, Math.max(p.holeStrokes, course.par + 3));
            } else {
                p.scores[r.holeIndex] = Math.min(MAX_STROKES, p.holeStrokes);
            }
            p.totalStrokes = p.scores.reduce((acc, v) => acc + (v || 0), 0);
        }

        if (r.holeIndex + 1 >= GOLF_COURSES.length) {
            r.phase = 'finished';
            r.holeDeadline = null;
        } else {
            r.phase = 'hole_summary';
            r.holeDeadline = Date.now() + 3500;
            r.phaseTimer = setTimeout(() => {
                r.phaseTimer = null;
                if (!this.rooms.has(r.roomId)) return;
                this.startHole(r, r.holeIndex + 1);
            }, 3500);
        }
        this.emitState(r);
        this.activityRoomService.notifyOverviewChanged(r.roomId);
    }

    private startHole(r: GolfRoom, index: number): void {
        this.stopTimers(r);
        r.holeIndex = index;
        const course = this.getCourse(r);
        r.phase = 'playing';
        r.holeStartedAt = Date.now();
        r.holeDeadline = r.holeStartedAt + HOLE_DURATION_MS;
        r.rushTriggered = false;

        r.players.forEach((p, i) => {
            const sp = getSpawnPos(course, i);
            p.x = sp.x;
            p.y = sp.y;
            p.lastSafeX = sp.x;
            p.lastSafeY = sp.y;
            p.vx = 0;
            p.vy = 0;
            p.holed = false;
            p.holeStrokes = 0;
        });

        // 30 Hz eş zamanlı fizik döngüsü (içte 3 alt adım = 90 Hz doğruluk)
        let lastTick = Date.now();
        r.physicsInterval = setInterval(() => {
            if (!this.rooms.has(r.roomId) || r.phase !== 'playing') {
                this.stopTimers(r);
                return;
            }
            const now = Date.now();
            const dt = Math.min(0.05, (now - lastTick) / 1000);
            lastTick = now;

            const allEvents: PhysicsEvent[] = [];
            const subSteps = 3;
            const subDt = dt / subSteps;
            const elapsed = now - r.holeStartedAt;

            for (let s = 0; s < subSteps; s++) {
                const evs = stepMultiBallPhysics(course, r.players, subDt, elapsed + s * subDt * 1000, MAX_STROKES);
                for (const ev of evs) allEvents.push(ev);
            }

            // İlk kişi deliğe sokarsa süreyi 15 saniyeye düşür
            const anyHoled = r.players.some((p) => p.holed);
            if (anyHoled && !r.rushTriggered && r.holeDeadline && r.holeDeadline - now > RUSH_REMAINING_MS) {
                r.rushTriggered = true;
                r.holeDeadline = now + RUSH_REMAINING_MS;
            }

            // Aktif hareket veya olay varsa tüm istemcilere tick yolla
            const anyMoving = r.players.some((p) => Math.hypot(p.vx, p.vy) > 0.5);
            const hasMovingWalls = Boolean(course.movingWalls && course.movingWalls.length > 0);
            if (anyMoving || allEvents.length > 0 || hasMovingWalls) {
                this.emitTick(r, allEvents);
            }

            const unfinished = r.players.filter((p) => !p.holed && !p.disconnected);
            if (unfinished.length === 0 || (r.holeDeadline && now >= r.holeDeadline)) {
                this.finishHole(r);
            }
        }, 33);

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
        } else if (r.phase === 'lobby' && r.players.length < 8) {
            const sp = getSpawnPos(GOLF_COURSES[0], r.players.length);
            r.players.push({
                userId,
                displayName,
                color: BALL_COLORS[r.players.length % BALL_COLORS.length],
                x: sp.x,
                y: sp.y,
                vx: 0,
                vy: 0,
                lastSafeX: sp.x,
                lastSafeY: sp.y,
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
        if (!r || r.phase !== 'playing') return { ok: false };
        if (!Number.isFinite(data?.angle) || !Number.isFinite(data?.power)) return { ok: false, error: 'Geçersiz vuruş.' };

        const player = r.players.find((p) => p.userId === userId);
        if (!player || player.holed) return { ok: false, error: 'Top zaten delikte.' };
        if (Math.hypot(player.vx, player.vy) > 12) return { ok: false, error: 'Top durmadan tekrar vuramazsın.' };
        if (player.holeStrokes >= MAX_STROKES) return { ok: false };

        const clampedPower = Math.max(0.08, Math.min(1, data.power));
        const speed = clampedPower * MAX_SPEED;
        player.lastSafeX = player.x;
        player.lastSafeY = player.y;
        player.vx = Math.cos(data.angle) * speed;
        player.vy = Math.sin(data.angle) * speed;
        player.holeStrokes++;
        this.emitTick(r, []);
        return { ok: true };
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
        }
        if (!this.cleanupIfEmpty(roomId)) {
            this.refreshHost(r);
            this.emitState(r);
            this.activityRoomService.notifyOverviewChanged(roomId);
        }
    }
}
