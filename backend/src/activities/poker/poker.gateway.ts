import {
    WebSocketGateway,
    WebSocketServer,
    SubscribeMessage,
    ConnectedSocket,
    MessageBody,
} from '@nestjs/websockets';
import { Logger, OnModuleInit } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { PokerService } from './poker.service';
import { PokerActionType, PokerSettings } from './types';

@WebSocketGateway({
    cors: { origin: '*' },
})
export class PokerGateway implements OnModuleInit {
    @WebSocketServer()
    server: Server;

    private readonly logger = new Logger(PokerGateway.name);

    constructor(private readonly pokerService: PokerService) { }

    onModuleInit(): void {
        this.pokerService.setRoomActivityBroadcaster((roomId, payload) => {
            if (this.server) {
                this.server.to(roomId).emit('poker:room-activity', payload);
            }
        });
        this.logger.log('🃏 PokerGateway hazır (Texas Hold\'em)');
    }

    @SubscribeMessage('poker:room-status')
    handleRoomStatus(
        @ConnectedSocket() client: Socket,
        @MessageBody() data?: { roomId?: string },
    ) {
        const roomId = data?.roomId || (client as any).roomId || 'main';
        return this.pokerService.getRoomStatus(roomId);
    }

    @SubscribeMessage('poker:join')
    handleJoin(
        @ConnectedSocket() client: Socket,
        @MessageBody() data?: { roomId?: string; userId?: string; displayName?: string },
    ) {
        return this.pokerService.joinView(client, data);
    }

    @SubscribeMessage('poker:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.pokerService.leaveView(client);
    }

    @SubscribeMessage('poker:sit')
    handleSit(
        @ConnectedSocket() client: Socket,
        @MessageBody() data?: { seatIndex?: number },
    ) {
        return this.pokerService.sit(client, data?.seatIndex);
    }

    @SubscribeMessage('poker:start')
    handleStart(@ConnectedSocket() client: Socket) {
        return this.pokerService.startGame(client);
    }

    @SubscribeMessage('poker:stand')
    handleStand(@ConnectedSocket() client: Socket) {
        return this.pokerService.stand(client);
    }

    @SubscribeMessage('poker:action')
    handleAction(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: { action: PokerActionType; amount?: number },
    ) {
        return this.pokerService.action(client, data);
    }

    @SubscribeMessage('poker:show-cards')
    handleShowCards(@ConnectedSocket() client: Socket) {
        return this.pokerService.showCards(client);
    }

    @SubscribeMessage('poker:rebuy')
    handleRebuy(
        @ConnectedSocket() client: Socket,
        @MessageBody() data?: { amount?: number },
    ) {
        return this.pokerService.rebuy(client, data?.amount);
    }

    @SubscribeMessage('poker:update-settings')
    handleUpdateSettings(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: Partial<PokerSettings>,
    ) {
        return this.pokerService.updateSettings(client, data || {});
    }

    @SubscribeMessage('poker:add-bot')
    handleAddBot(@ConnectedSocket() client: Socket) {
        return this.pokerService.addBot(client);
    }

    @SubscribeMessage('poker:remove-bot')
    handleRemoveBot(
        @ConnectedSocket() client: Socket,
        @MessageBody() data?: { seatIndex?: number },
    ) {
        return this.pokerService.removeBot(client, data?.seatIndex);
    }

    @SubscribeMessage('poker:emoji')
    handleEmoji(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: { emoji: string },
    ) {
        return this.pokerService.sendEmoji(client, data?.emoji || '');
    }
}
