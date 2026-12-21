import {
    WebSocketGateway,
    WebSocketServer,
    SubscribeMessage,
    ConnectedSocket,
    MessageBody,
} from '@nestjs/websockets';
import { Logger, OnModuleInit } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { ActivityRoomService } from './activity-room.service';

@WebSocketGateway({
    cors: { origin: '*' },
})
export class ActivitiesGateway implements OnModuleInit {
    @WebSocketServer()
    server: Server;

    private readonly logger = new Logger(ActivitiesGateway.name);

    constructor(private readonly activityRoomService: ActivityRoomService) { }

    onModuleInit(): void {
        this.activityRoomService.setOverviewBroadcaster((roomId, payload) => {
            if (this.server) {
                this.server.to(roomId).emit('activities:overview', payload);
            }
        });
        this.logger.log('🎮 ActivitiesGateway hazır (Oda Sahibi & Oyun Merkezi)');
    }

    @SubscribeMessage('activities:get-overview')
    handleGetOverview(
        @ConnectedSocket() client: Socket,
        @MessageBody() data?: { roomId?: string },
    ) {
        const roomId = data?.roomId || (client as any).roomId || 'main';
        return this.activityRoomService.getRoomOverview(roomId);
    }
}
