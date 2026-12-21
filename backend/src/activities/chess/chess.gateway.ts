import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { ChessColor, ChessService, TimeControl } from './chess.service';

@WebSocketGateway({ cors: { origin: '*' } })
export class ChessGateway {
    constructor(private readonly service: ChessService) { }

    @SubscribeMessage('chess:join')
    handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data?: any) {
        return this.service.joinView(client, data);
    }

    @SubscribeMessage('chess:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.service.leaveView(client);
    }

    @SubscribeMessage('chess:sit')
    handleSit(@ConnectedSocket() client: Socket, @MessageBody() data: { color: ChessColor }) {
        return this.service.sit(client, data.color);
    }

    @SubscribeMessage('chess:stand')
    handleStand(@ConnectedSocket() client: Socket) {
        return this.service.stand(client);
    }

    @SubscribeMessage('chess:swap')
    handleSwap(@ConnectedSocket() client: Socket) {
        return this.service.swapSides(client);
    }

    @SubscribeMessage('chess:time-control')
    handleTime(@ConnectedSocket() client: Socket, @MessageBody() data: { timeControl: TimeControl }) {
        return this.service.setTimeControl(client, data.timeControl);
    }

    @SubscribeMessage('chess:start')
    handleStart(@ConnectedSocket() client: Socket) {
        return this.service.startGame(client);
    }

    @SubscribeMessage('chess:move')
    handleMove(@ConnectedSocket() client: Socket, @MessageBody() data: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }) {
        return this.service.makeMove(client, data);
    }

    @SubscribeMessage('chess:resign')
    handleResign(@ConnectedSocket() client: Socket) {
        return this.service.resign(client);
    }

    @SubscribeMessage('chess:offer-draw')
    handleOfferDraw(@ConnectedSocket() client: Socket) {
        return this.service.offerDraw(client);
    }

    @SubscribeMessage('chess:respond-draw')
    handleRespondDraw(@ConnectedSocket() client: Socket, @MessageBody() data: { accept: boolean }) {
        return this.service.respondDraw(client, Boolean(data?.accept));
    }

    @SubscribeMessage('chess:reset')
    handleReset(@ConnectedSocket() client: Socket) {
        return this.service.resetGame(client);
    }
}
