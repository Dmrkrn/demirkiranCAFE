import { Global, Module } from '@nestjs/common';
import { ActivityRoomService } from './activity-room.service';
import { ActivitiesGateway } from './activities.gateway';
import { BlackjackService } from '../blackjack/blackjack.service';
import { BlackjackGateway } from '../blackjack/blackjack.gateway';
import { IsimSehirService } from '../isim-sehir/isim-sehir.service';
import { IsimSehirGateway } from '../isim-sehir/isim-sehir.gateway';
import { ChessService } from '../chess/chess.service';
import { ChessGateway } from '../chess/chess.gateway';
import { MiniGolfService } from '../minigolf/minigolf.service';
import { MiniGolfGateway } from '../minigolf/minigolf.gateway';
import { RouletteService } from '../roulette/roulette.service';
import { RouletteGateway } from '../roulette/roulette.gateway';
import { UcIkiBirService } from '../uc-iki-bir/uc-iki-bir.service';
import { UcIkiBirGateway } from '../uc-iki-bir/uc-iki-bir.gateway';

@Global()
@Module({
    providers: [
        ActivityRoomService,
        ActivitiesGateway,
        BlackjackService,
        BlackjackGateway,
        IsimSehirService,
        IsimSehirGateway,
        ChessService,
        ChessGateway,
        MiniGolfService,
        MiniGolfGateway,
        RouletteService,
        RouletteGateway,
        UcIkiBirService,
        UcIkiBirGateway,
    ],
    exports: [ActivityRoomService],
})
export class ActivitiesModule { }
