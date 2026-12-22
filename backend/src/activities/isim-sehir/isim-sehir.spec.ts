import { calculateRoundScores, IsimSehirService } from './isim-sehir.service';
import { trNormalizeWord, trUpper, validateCategoryEntry } from './turkish-dictionary';

describe('Isim Sehir Hayvan (isimsehir.tr) dictionary & scoring', () => {
    test('Turkish uppercase normalization handles i->İ and ı->I deterministically', () => {
        expect(trUpper('istanbul')).toBe('İSTANBUL');
        expect(trUpper('ısparta')).toBe('ISPARTA');
        expect(trNormalizeWord('  izmir! ')).toBe('İZMİR');
        expect(trNormalizeWord('şanlıurfa')).toBe('ŞANLIURFA');
    });

    test('Combined Ülke/Şehir and Ünlü categories auto-accept valid Turkish entries', () => {
        expect(validateCategoryEntry('sehir_ulke', 'A', 'Ankara').status).toBe('auto_accept');
        expect(validateCategoryEntry('sehir_ulke', 'A', 'Almanya').status).toBe('auto_accept');
        expect(validateCategoryEntry('sehir_ulke', 'İ', 'istanbul').status).toBe('auto_accept');
        expect(validateCategoryEntry('unlu', 'T', 'Tarkan').status).toBe('auto_accept');
        expect(validateCategoryEntry('unlu', 'C', 'Cem Yılmaz').status).toBe('auto_accept');
        expect(validateCategoryEntry('hayvan', 'K', 'kedi').status).toBe('auto_accept');
        expect(validateCategoryEntry('sehir_ulke', 'B', 'Ankara').status).toBe('auto_reject');
        expect(validateCategoryEntry('isim', 'A', '123').status).toBe('auto_reject');
        expect(validateCategoryEntry('isim', 'A', '').status).toBe('empty');
    });

    test('Unrecognized word with correct starting letter goes to pending_vote', () => {
        const res = validateCategoryEntry('unlu', 'Z', 'ZorluSanatci');
        expect(res.status).toBe('pending_vote');
        expect(res.normalized).toBe('ZORLUSANATCİ');
    });

    test('Classic 20 / 10 / 5 / 0 scoring plus finish-order speed bonus (+15/+10/+5)', () => {
        const empty = { rawAnswer: '', normalized: '', accepted: false, source: 'empty' as const };
        const result = calculateRoundScores([
            {
                userId: 'u1',
                displayName: 'Ali',
                finishRank: 1, // 3 accepted -> +15 speed bonus
                validated: {
                    isim: { rawAnswer: 'Ahmet', normalized: 'AHMET', accepted: true, source: 'auto' }, // duplicate -> 5
                    sehir_ulke: { rawAnswer: 'Ankara', normalized: 'ANKARA', accepted: true, source: 'auto' }, // unique -> 10
                    hayvan: { rawAnswer: 'Aslan', normalized: 'ASLAN', accepted: true, source: 'auto' }, // only one -> 20
                    bitki: empty,
                    esya: empty,
                    unlu: empty,
                },
            },
            {
                userId: 'u2',
                displayName: 'Ayşe',
                finishRank: 2, // only 2 accepted -> 0 speed bonus
                validated: {
                    isim: { rawAnswer: 'Ahmet', normalized: 'AHMET', accepted: true, source: 'auto' }, // duplicate -> 5
                    sehir_ulke: { rawAnswer: 'Almanya', normalized: 'ALMANYA', accepted: true, source: 'auto' }, // unique -> 10
                    hayvan: { rawAnswer: 'Bizon', normalized: 'BİZON', accepted: false, source: 'auto' }, // rejected -> 0
                    bitki: empty,
                    esya: empty,
                    unlu: empty,
                },
            },
            {
                userId: 'u3',
                displayName: 'Can',
                finishRank: 3, // 3 accepted -> +5 speed bonus
                validated: {
                    isim: empty,
                    sehir_ulke: empty,
                    hayvan: empty,
                    bitki: { rawAnswer: 'Armut', normalized: 'ARMUT', accepted: true, source: 'auto' }, // only one -> 20
                    esya: { rawAnswer: 'Ayna', normalized: 'AYNA', accepted: true, source: 'auto' }, // only one -> 20
                    unlu: { rawAnswer: 'Ajda Pekkan', normalized: 'AJDA PEKKAN', accepted: true, source: 'auto' }, // only one -> 20
                },
            },
        ]);

        expect(result[0].speedBonus).toBe(15);
        expect(result[0].roundScore).toBe(50); // 35 + 15
        expect(result[1].speedBonus).toBe(0);
        expect(result[1].roundScore).toBe(15);
        expect(result[2].speedBonus).toBe(5);
        expect(result[2].roundScore).toBe(65); // 60 + 5
    });

    test('Voting phase has no timer and finishes automatically when all active players vote or remaining leave', () => {
        const mockActivityRoom = {
            registerStatusProvider: jest.fn(),
            registerLeaveListener: jest.fn(),
            notifyOverviewChanged: jest.fn(),
        } as any;
        const service = new IsimSehirService(mockActivityRoom);

        const makeClient = (id: string, userId: string, displayName: string) => ({
            id,
            roomId: 'vote-room',
            deviceId: userId,
            username: displayName,
            connected: true,
            emit: jest.fn(),
        }) as any;

        const c1 = makeClient('s1', 'u1', 'Ali');
        const c2 = makeClient('s2', 'u2', 'Ayşe');

        service.joinView(c1);
        service.joinView(c2);
        service.startGame(c1);

        const letter = c1.emit.mock.calls[c1.emit.mock.calls.length - 1][1].currentLetter;
        const mysteryWord = `${letter}zxqwm`;

        service.submitAnswers(c1, { unlu: mysteryWord });
        service.submitAnswers(c2, {});

        const snapAfterSubmit = c1.emit.mock.calls[c1.emit.mock.calls.length - 1][1];
        expect(snapAfterSubmit.phase).toBe('voting');
        expect(snapAfterSubmit.phaseDeadline).toBeNull();
        expect(snapAfterSubmit.pendingVotes.length).toBe(1);

        const itemId = snapAfterSubmit.pendingVotes[0].itemId;

        // Only 1st player votes -> still in voting
        service.castVote(c1, itemId, true);
        const snapAfterOneVote = c1.emit.mock.calls[c1.emit.mock.calls.length - 1][1];
        expect(snapAfterOneVote.phase).toBe('voting');
        expect(snapAfterOneVote.phaseDeadline).toBeNull();

        // 2nd player votes -> finishes immediately
        service.castVote(c2, itemId, true);
        const snapAfterAllVotes = c1.emit.mock.calls[c1.emit.mock.calls.length - 1][1];
        expect(['round_results', 'match_over']).toContain(snapAfterAllVotes.phase);

        // Also verify disconnect/leave auto-finalizes voting when remaining active players have already voted
        const c3 = makeClient('s3', 'u3', 'Can');
        const c4 = makeClient('s4', 'u4', 'Deniz');
        const makeRoomClient = (id: string, userId: string, displayName: string) => ({
            id,
            roomId: 'vote-leave-room',
            deviceId: userId,
            username: displayName,
            connected: true,
            emit: jest.fn(),
        }) as any;
        const l1 = makeRoomClient(c3.id, c3.deviceId, c3.username);
        const l2 = makeRoomClient(c4.id, c4.deviceId, c4.username);
        service.joinView(l1);
        service.joinView(l2);
        service.startGame(l1);
        const lLetter = l1.emit.mock.calls[l1.emit.mock.calls.length - 1][1].currentLetter;
        service.submitAnswers(l1, { unlu: `${lLetter}zxqwn` });
        service.submitAnswers(l2, {});
        const lSnap = l1.emit.mock.calls[l1.emit.mock.calls.length - 1][1];
        expect(lSnap.phase).toBe('voting');
        expect(lSnap.phaseDeadline).toBeNull();
        service.castVote(l1, lSnap.pendingVotes[0].itemId, true);
        expect(l1.emit.mock.calls[l1.emit.mock.calls.length - 1][1].phase).toBe('voting');

        service.leaveView(l2);
        const snapAfterLeave = l1.emit.mock.calls[l1.emit.mock.calls.length - 1][1];
        expect(['round_results', 'match_over']).toContain(snapAfterLeave.phase);

        service.onModuleDestroy();
    });
});
