import { Injectable, Logger } from '@nestjs/common';

export type ActivityKey = 'poker' | 'blackjack' | 'roulette' | 'isim-sehir' | 'chess' | 'minigolf' | 'uc-iki-bir';

export interface ActivityStatusInfo {
    active: boolean;
    participantCount: number;
    phaseLabel: string;
}

export interface RoomOverviewPayload {
    roomId: string;
    hostUserId: string | null;
    hostDisplayName: string | null;
    activities: Record<ActivityKey, ActivityStatusInfo>;
}

export interface RoomMember {
    socketId: string;
    userId: string;
    displayName: string;
    joinedAt: number;
}

const ALL_ACTIVITIES: ActivityKey[] = ['poker', 'blackjack', 'roulette', 'isim-sehir', 'chess', 'minigolf', 'uc-iki-bir'];

@Injectable()
export class ActivityRoomService {
    private readonly logger = new Logger(ActivityRoomService.name);
    private readonly membersByRoom = new Map<string, RoomMember[]>();
    private readonly statusProviders = new Map<ActivityKey, (roomId: string) => ActivityStatusInfo>();
    private readonly leaveListeners: Array<(roomId: string, socketId: string, userId: string, isExplicitLeave: boolean) => void> = [];
    private readonly hostChangeListeners: Array<(roomId: string, hostUserId: string | null) => void> = [];
    private overviewBroadcaster: ((roomId: string, payload: RoomOverviewPayload) => void) | null = null;

    public setOverviewBroadcaster(fn: (roomId: string, payload: RoomOverviewPayload) => void): void {
        this.overviewBroadcaster = fn;
    }

    public registerStatusProvider(key: ActivityKey, fn: (roomId: string) => ActivityStatusInfo): void {
        this.statusProviders.set(key, fn);
    }

    public registerLeaveListener(
        fn: (roomId: string, socketId: string, userId: string, isExplicitLeave: boolean) => void,
    ): void {
        this.leaveListeners.push(fn);
    }

    public registerHostChangeListener(fn: (roomId: string, hostUserId: string | null) => void): void {
        this.hostChangeListeners.push(fn);
    }

    public getRoomMembers(roomId: string): RoomMember[] {
        return [...(this.membersByRoom.get(roomId) || [])];
    }

    public getRoomHost(roomId: string): { userId: string; displayName: string } | null {
        const list = this.membersByRoom.get(roomId);
        if (!list || list.length === 0) return null;
        return { userId: list[0].userId, displayName: list[0].displayName };
    }

    public isRoomHost(roomId: string, userId: string): boolean {
        const host = this.getRoomHost(roomId);
        return Boolean(host && host.userId === userId);
    }

    public onMemberJoined(roomId: string, socketId: string, userId: string, displayName: string): void {
        // Kullanıcı başka bir odada kayıtlıysa önce oradan çıkar
        for (const [otherRoomId, list] of this.membersByRoom.entries()) {
            if (otherRoomId === roomId) continue;
            const prevIdx = list.findIndex((m) => m.socketId === socketId || m.userId === userId);
            if (prevIdx >= 0) {
                const prevHost = list[0]?.userId || null;
                list.splice(prevIdx, 1);
                if (list.length === 0) this.membersByRoom.delete(otherRoomId);
                for (const fn of this.leaveListeners) {
                    try { fn(otherRoomId, socketId, userId, true); } catch (err) { this.logger.warn(err); }
                }
                const nextHost = this.getRoomHost(otherRoomId)?.userId || null;
                if (prevHost !== nextHost) {
                    this.notifyHostChanged(otherRoomId, nextHost);
                }
                this.notifyOverviewChanged(otherRoomId);
            }
        }

        let list = this.membersByRoom.get(roomId);
        if (!list) {
            list = [];
            this.membersByRoom.set(roomId, list);
        }

        const prevHost = list[0]?.userId || null;
        const existingIdx = list.findIndex((m) => m.userId === userId);
        if (existingIdx >= 0) {
            list[existingIdx].socketId = socketId;
            list[existingIdx].displayName = displayName;
        } else {
            list.push({
                socketId,
                userId,
                displayName,
                joinedAt: Date.now(),
            });
        }

        // İlk katılan kişi daima oda sahibi olur
        const nextHost = list[0]?.userId || null;
        if (prevHost !== nextHost) {
            this.logger.log(`👑 Oda sahibi (${roomId}): ${list[0]?.displayName || 'Yok'}`);
            this.notifyHostChanged(roomId, nextHost);
        }
        this.notifyOverviewChanged(roomId);
    }

    public onMemberLeft(roomId: string | undefined, socketId: string, userId: string | undefined, isExplicitLeave: boolean): void {
        const targetRooms = roomId ? [roomId] : Array.from(this.membersByRoom.keys());
        for (const rid of targetRooms) {
            const list = this.membersByRoom.get(rid);
            if (list && list.length > 0) {
                const prevHost = list[0]?.userId || null;
                const idx = list.findIndex((m) => m.socketId === socketId || (userId && m.userId === userId));
                if (idx >= 0) {
                    list.splice(idx, 1);
                }
                if (list.length === 0) {
                    this.membersByRoom.delete(rid);
                }
                const nextHost = this.getRoomHost(rid)?.userId || null;
                if (prevHost !== nextHost) {
                    this.logger.log(`👑 Oda sahibi değişti (${rid}): ${this.getRoomHost(rid)?.displayName || 'Yok'}`);
                    this.notifyHostChanged(rid, nextHost);
                }
            }

            const resolvedUserId = userId || socketId;
            for (const fn of this.leaveListeners) {
                try { fn(rid, socketId, resolvedUserId, isExplicitLeave); } catch (err) { this.logger.warn(err); }
            }
            this.notifyOverviewChanged(rid);
        }
    }

    private notifyHostChanged(roomId: string, hostUserId: string | null): void {
        for (const fn of this.hostChangeListeners) {
            try { fn(roomId, hostUserId); } catch (err) { this.logger.warn(err); }
        }
    }

    public getRoomOverview(roomId: string): RoomOverviewPayload {
        const activities = {} as Record<ActivityKey, ActivityStatusInfo>;
        for (const key of ALL_ACTIVITIES) {
            const provider = this.statusProviders.get(key);
            activities[key] = provider
                ? provider(roomId)
                : { active: false, participantCount: 0, phaseLabel: 'Hazır' };
        }
        // Sahiplik artık sesli oda bazında değil, her oyunun kendi içinde (ilk giren kişi) tutulur.
        return {
            roomId,
            hostUserId: null,
            hostDisplayName: null,
            activities,
        };
    }

    public notifyOverviewChanged(roomId: string): void {
        if (!this.overviewBroadcaster) return;
        this.overviewBroadcaster(roomId, this.getRoomOverview(roomId));
    }
}
