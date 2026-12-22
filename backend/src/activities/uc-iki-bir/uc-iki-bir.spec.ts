import { CLUBS_CATALOG } from './clubs-catalog';
import { matchClubFromTranscript, matchFootballerFromPool } from './phonetic-match';
import { UcIkiBirService } from './uc-iki-bir.service';
import { CommonPlayer } from './uc-iki-bir.types';
import * as wikidata from './wikidata-football';

describe('3 - 2 - 1 Futbol matching & state machine', () => {
    test('matchClubFromTranscript resolves Turkish spoken aliases and spellings', () => {
        expect(matchClubFromTranscript('Galatasaray', CLUBS_CATALOG)?.qid).toBe('Q483155');
        expect(matchClubFromTranscript('cimbom', CLUBS_CATALOG)?.qid).toBe('Q483155');
        expect(matchClubFromTranscript('Fener', CLUBS_CATALOG)?.qid).toBe('Q168635');
        expect(matchClubFromTranscript('Mançester Yunaytıd', CLUBS_CATALOG)?.qid).toBe('Q18656');
        expect(matchClubFromTranscript('Barça', CLUBS_CATALOG)?.qid).toBe('Q7156');
        expect(matchClubFromTranscript('Borussia Dortmund', CLUBS_CATALOG)?.qid).toBe('Q41420');
        expect(matchClubFromTranscript('İnter', CLUBS_CATALOG)?.qid).toBe('Q631');
    });

    test('matchFootballerFromPool resolves Turkish phonetic pronunciations', () => {
        const pool: CommonPlayer[] = [
            { qid: 'Q1', name: 'Wesley Sneijder', aliases: ['Sneijder'] },
            { qid: 'Q2', name: 'Ricardo Quaresma', aliases: ['Quaresma'] },
            { qid: 'Q3', name: 'Didier Drogba', aliases: ['Drogba'] },
            { qid: 'Q4', name: 'Mesut Özil', aliases: ['Özil'] },
        ];
        expect(matchFootballerFromPool('Vesli Şinayder', pool)?.name).toBe('Wesley Sneijder');
        expect(matchFootballerFromPool('Kuarizma', pool)?.name).toBe('Ricardo Quaresma');
        expect(matchFootballerFromPool('Drogba', pool)?.name).toBe('Didier Drogba');
        expect(matchFootballerFromPool('Mesut Özil', pool)?.name).toBe('Mesut Özil');
    });

    test('state machine enforces host-started countdowns, simultaneity & awards points', async () => {
        jest.useFakeTimers();
        const spyFetch = jest.spyOn(wikidata, 'fetchCommonPlayers').mockResolvedValue({
            ok: true,
            players: [{ qid: 'Q1', name: 'Wesley Sneijder', aliases: [] }],
        });
        const spyVerify = jest.spyOn(wikidata, 'verifyPlayerPlayedForBoth').mockResolvedValue(null);

        const mockActivityRoom = {
            registerStatusProvider: jest.fn(),
            registerLeaveListener: jest.fn(),
            notifyOverviewChanged: jest.fn(),
        } as any;
        const service = new UcIkiBirService(mockActivityRoom);

        const makeClient = (id: string, userId: string, name: string) => ({
            id,
            roomId: 'r-321',
            deviceId: userId,
            username: name,
            connected: true,
            emit: jest.fn(),
        }) as any;

        const c1 = makeClient('s1', 'u1', 'Ali');
        const c2 = makeClient('s2', 'u2', 'Bora');
        const lastSnap = (c: any) => c.emit.mock.calls[c.emit.mock.calls.length - 1][1];

        service.joinView(c1);
        service.joinView(c2);
        service.sit(c1, 0);
        service.sit(c2, 1);

        expect(lastSnap(c1).hostUserId).toBe('u1');
        expect(service.updateSettings(c2, { targetScore: 3 }).ok).toBe(false);
        expect(service.updateSettings(c1, { targetScore: 3 }).ok).toBe(true);

        // Host starts countdown
        expect(service.startCountdown(c2).ok).toBe(false);
        expect(service.startCountdown(c1).ok).toBe(true);
        expect(lastSnap(c1).phase).toBe('countdown');

        jest.advanceTimersByTime(3000);
        expect(lastSnap(c1).phase).toBe('speak_teams');

        // Same club -> fault, round_paused (does NOT auto restart)
        await service.handleTextInput(c1, 'Galatasaray');
        await service.handleTextInput(c2, 'Galatasaray');
        expect(lastSnap(c1).phase).toBe('round_paused');
        expect(lastSnap(c1).banner?.kind).toBe('fault');

        // Host starts again, valid simultaneous clubs + correct answer
        expect(service.startCountdown(c1).ok).toBe(true);
        jest.advanceTimersByTime(3000);
        await service.handleTextInput(c1, 'Galatasaray');
        await service.handleTextInput(c2, 'Inter');
        expect(lastSnap(c1).phase).toBe('guessing');

        // Allow mocked promise to flush
        await Promise.resolve();
        await Promise.resolve();

        await service.handleTextInput(c2, 'şinayder');
        const snapWin = lastSnap(c1);
        expect(snapWin.phase).toBe('round_paused');
        expect(snapWin.seats[1].score).toBe(1);
        expect(snapWin.banner?.kind).toBe('point');

        // Even after waiting 15s, countdown does NOT auto-start
        jest.advanceTimersByTime(15000);
        expect(lastSnap(c1).phase).toBe('round_paused');

        // Late second player (> 1800ms gap) -> simultaneity fault
        expect(service.startCountdown(c1).ok).toBe(true);
        jest.advanceTimersByTime(3000);
        await service.handleTextInput(c1, 'Galatasaray');
        jest.advanceTimersByTime(2200);
        await service.handleTextInput(c2, 'Real Madrid');
        expect(lastSnap(c1).phase).toBe('round_paused');
        expect(lastSnap(c1).banner?.title).toContain('Aynı anda');

        spyFetch.mockRestore();
        spyVerify.mockRestore();
        service.onModuleDestroy();
        jest.useRealTimers();
    });
});
