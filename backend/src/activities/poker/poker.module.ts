import { Global, Module } from '@nestjs/common';
import { PokerService } from './poker.service';
import { PokerGateway } from './poker.gateway';

@Global()
@Module({
    providers: [PokerService, PokerGateway],
    exports: [PokerService],
})
export class PokerModule { }
