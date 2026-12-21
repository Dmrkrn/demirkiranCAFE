import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { MiniGolfService } from './minigolf.service';

@WebSocketGateway({ cors: { origin: '*' } })
export class MiniGolfGateway {
    constructor(private readonly service: MiniGolfService) { }

    @SubscribeMessage('minigolf:join')
    handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data?: any) {
        return this.service.joinView(client, data);
    }

    @SubscribeMessage('minigolf:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.service.leaveView(client);
    }

    @SubscribeMessage('minigolf:start')
    handleStart(@ConnectedSocket() client: Socket) {
        return this.service.startGame(client);
    }

    @SubscribeMessage('minigolf:shoot')
    handleShoot(@ConnectedSocket() client: Socket, @MessageBody() data: { angle: number; power: number }) {
        return this.service.shoot(client, data);
    }
}
