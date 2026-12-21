import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { MediasoupModule } from './mediasoup/mediasoup.module';
import { MusicBotModule } from './music-bot/music-bot.module';
import { ActivitiesModule } from './activities/shared/activities.module';
import { PokerModule } from './activities/poker/poker.module';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ActivitiesModule,
    MediasoupModule,
    MusicBotModule,
    PokerModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }

