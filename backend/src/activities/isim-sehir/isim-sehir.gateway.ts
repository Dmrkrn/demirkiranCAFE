import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { IsimSehirService } from './isim-sehir.service';
import { IsimSehirCategory } from './turkish-dictionary';

@WebSocketGateway({ cors: { origin: '*' } })
export class IsimSehirGateway {
    constructor(private readonly service: IsimSehirService) { }

    @SubscribeMessage('isimsehir:join')
    handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data?: any) {
        return this.service.joinView(client, data);
    }

    @SubscribeMessage('isimsehir:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.service.leaveView(client);
    }

    @SubscribeMessage('isimsehir:settings')
    handleSettings(@ConnectedSocket() client: Socket, @MessageBody() data: { totalRounds?: number; roundSeconds?: number }) {
        return this.service.updateSettings(client, data || {});
    }

    @SubscribeMessage('isimsehir:start')
    handleStart(@ConnectedSocket() client: Socket) {
        return this.service.startGame(client);
    }

    @SubscribeMessage('isimsehir:next')
    handleNext(@ConnectedSocket() client: Socket) {
        return this.service.nextRoundByHost(client);
    }

    @SubscribeMessage('isimsehir:draft')
    handleDraft(@ConnectedSocket() client: Socket, @MessageBody() data: { answers: Partial<Record<IsimSehirCategory, string>> }) {
        return this.service.saveDraft(client, data?.answers || {});
    }

    @SubscribeMessage('isimsehir:submit')
    handleSubmit(@ConnectedSocket() client: Socket, @MessageBody() data?: { answers?: Partial<Record<IsimSehirCategory, string>> }) {
        return this.service.submitAnswers(client, data?.answers);
    }

    @SubscribeMessage('isimsehir:vote')
    handleVote(@ConnectedSocket() client: Socket, @MessageBody() data: { itemId: string; approve: boolean }) {
        return this.service.castVote(client, data?.itemId, Boolean(data?.approve));
    }
}
