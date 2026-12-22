import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { BlackjackService } from './blackjack.service';
import { BlackjackActionType } from './blackjack.types';

@WebSocketGateway({ cors: { origin: '*' } })
export class BlackjackGateway {
    constructor(private readonly service: BlackjackService) { }

    @SubscribeMessage('blackjack:join')
    handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data?: any) {
        return this.service.joinView(client, data);
    }

    @SubscribeMessage('blackjack:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.service.leaveView(client);
    }

    @SubscribeMessage('blackjack:sit')
    handleSit(@ConnectedSocket() client: Socket, @MessageBody() data?: { seatIndex?: number }) {
        return this.service.sit(client, data?.seatIndex);
    }

    @SubscribeMessage('blackjack:stand')
    handleStand(@ConnectedSocket() client: Socket) {
        return this.service.stand(client);
    }

    @SubscribeMessage('blackjack:start')
    handleStart(@ConnectedSocket() client: Socket) {
        return this.service.startGame(client);
    }

    @SubscribeMessage('blackjack:bet')
    handleBet(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: { amount: number; lock?: boolean; sideBets?: { perfectPairs?: number; twentyOnePlusThree?: number } },
    ) {
        return this.service.placeBet(client, data?.amount ?? 0, Boolean(data?.lock), data?.sideBets);
    }

    @SubscribeMessage('blackjack:action')
    handleAction(@ConnectedSocket() client: Socket, @MessageBody() data: { action: BlackjackActionType }) {
        return this.service.action(client, data?.action);
    }

    @SubscribeMessage('blackjack:rebuy')
    handleRebuy(@ConnectedSocket() client: Socket) {
        return this.service.rebuy(client);
    }

    @SubscribeMessage('blackjack:add-bot')
    handleAddBot(@ConnectedSocket() client: Socket) {
        return this.service.addBot(client);
    }

    @SubscribeMessage('blackjack:remove-bot')
    handleRemoveBot(@ConnectedSocket() client: Socket) {
        return this.service.removeBot(client);
    }
}
