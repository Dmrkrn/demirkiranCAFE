import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { RouletteService } from './roulette.service';
import type { RouletteBet } from './roulette.types';

@WebSocketGateway({ cors: { origin: '*' } })
export class RouletteGateway {
    constructor(private readonly service: RouletteService) { }

    @SubscribeMessage('roulette:join')
    handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data?: any) {
        return this.service.joinView(client, data);
    }

    @SubscribeMessage('roulette:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.service.leaveView(client);
    }

    @SubscribeMessage('roulette:start')
    handleStart(@ConnectedSocket() client: Socket) {
        return this.service.startGame(client);
    }

    @SubscribeMessage('roulette:spin-now')
    handleSpinNow(@ConnectedSocket() client: Socket) {
        return this.service.spinNow(client);
    }

    @SubscribeMessage('roulette:place-bet')
    handleBet(@ConnectedSocket() client: Socket, @MessageBody() bet: RouletteBet) {
        return this.service.placeBet(client, bet);
    }

    @SubscribeMessage('roulette:undo-bet')
    handleUndo(@ConnectedSocket() client: Socket) {
        return this.service.undoBet(client);
    }

    @SubscribeMessage('roulette:clear-bets')
    handleClear(@ConnectedSocket() client: Socket) {
        return this.service.clearBets(client);
    }

    @SubscribeMessage('roulette:repeat-bets')
    handleRepeat(@ConnectedSocket() client: Socket) {
        return this.service.repeatLastBets(client);
    }

    @SubscribeMessage('roulette:rebuy')
    handleRebuy(@ConnectedSocket() client: Socket) {
        return this.service.rebuy(client);
    }
}
