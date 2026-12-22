import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { UcIkiBirService } from './uc-iki-bir.service';

@WebSocketGateway({ cors: { origin: '*' } })
export class UcIkiBirGateway {
    constructor(private readonly service: UcIkiBirService) { }

    @SubscribeMessage('ucikibir:join')
    handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data?: any) {
        return this.service.joinView(client, data);
    }

    @SubscribeMessage('ucikibir:leave-view')
    handleLeaveView(@ConnectedSocket() client: Socket) {
        return this.service.leaveView(client);
    }

    @SubscribeMessage('ucikibir:sit')
    handleSit(@ConnectedSocket() client: Socket, @MessageBody() data?: { seatIndex?: 0 | 1 }) {
        return this.service.sit(client, data?.seatIndex);
    }

    @SubscribeMessage('ucikibir:stand')
    handleStand(@ConnectedSocket() client: Socket) {
        return this.service.stand(client);
    }

    @SubscribeMessage('ucikibir:settings')
    handleSettings(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: { targetScore?: number; guessSeconds?: number },
    ) {
        return this.service.updateSettings(client, data);
    }

    @SubscribeMessage('ucikibir:set-api-key')
    handleSetApiKey(@ConnectedSocket() client: Socket, @MessageBody() data: { apiKey: string }) {
        return this.service.setApiKey(client, data?.apiKey || '');
    }

    @SubscribeMessage('ucikibir:start-countdown')
    handleStartCountdown(@ConnectedSocket() client: Socket) {
        return this.service.startCountdown(client);
    }

    @SubscribeMessage('ucikibir:reset-match')
    handleResetMatch(@ConnectedSocket() client: Socket) {
        return this.service.resetMatch(client);
    }

    @SubscribeMessage('ucikibir:voice')
    handleVoice(
        @ConnectedSocket() client: Socket,
        @MessageBody() data: { audioBase64?: string; durationMs?: number; clientOffsetMs?: number },
    ) {
        return this.service.handleVoiceUtterance(client, data);
    }

    @SubscribeMessage('ucikibir:text-input')
    handleTextInput(@ConnectedSocket() client: Socket, @MessageBody() data: { text?: string }) {
        return this.service.handleTextInput(client, data?.text || '');
    }

    @SubscribeMessage('ucikibir:object')
    handleObject(@ConnectedSocket() client: Socket) {
        return this.service.openObjection(client);
    }

    @SubscribeMessage('ucikibir:vote')
    handleVote(@ConnectedSocket() client: Socket, @MessageBody() data: { approve?: boolean }) {
        return this.service.castVote(client, Boolean(data?.approve));
    }

    @SubscribeMessage('ucikibir:finalize-vote')
    handleFinalizeVote(@ConnectedSocket() client: Socket) {
        return this.service.finalizeVoteByHost(client);
    }
}
