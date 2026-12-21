import { calculateRoundScores } from './isim-sehir.service';
import { trNormalizeWord, trUpper, validateCategoryEntry } from './turkish-dictionary';

describe('Isim Sehir Hayvan dictionary & scoring', () => {
    test('Turkish uppercase normalization handles i->İ and ı->I deterministically', () => {
        expect(trUpper('istanbul')).toBe('İSTANBUL');
        expect(trUpper('ısparta')).toBe('ISPARTA');
        expect(trNormalizeWord('  izmir! ')).toBe('İZMİR');
        expect(trNormalizeWord('şanlıurfa')).toBe('ŞANLIURFA');
    });

    test('Dictionary auto-accepts known words and auto-rejects wrong starting letter', () => {
        expect(validateCategoryEntry('sehir', 'A', 'Ankara').status).toBe('auto_accept');
        expect(validateCategoryEntry('sehir', 'İ', 'istanbul').status).toBe('auto_accept');
        expect(validateCategoryEntry('hayvan', 'K', 'kedi').status).toBe('auto_accept');
        expect(validateCategoryEntry('sehir', 'B', 'Ankara').status).toBe('auto_reject');
        expect(validateCategoryEntry('isim', 'A', '123').status).toBe('auto_reject');
        expect(validateCategoryEntry('isim', 'A', '').status).toBe('empty');
    });

    test('Unrecognized word with correct starting letter goes to pending_vote', () => {
        const res = validateCategoryEntry('isim', 'Z', 'Zorbey');
        expect(res.status).toBe('pending_vote');
        expect(res.normalized).toBe('ZORBEY');
    });

    test('Classic 20 / 10 / 5 / 0 round scoring', () => {
        const empty = { rawAnswer: '', normalized: '', accepted: false, source: 'empty' as const };
        const result = calculateRoundScores([
            {
                userId: 'u1',
                displayName: 'Ali',
                validated: {
                    isim: { rawAnswer: 'Ahmet', normalized: 'AHMET', accepted: true, source: 'auto' }, // duplicate -> 5
                    sehir: { rawAnswer: 'Ankara', normalized: 'ANKARA', accepted: true, source: 'auto' }, // unique among 2 -> 10
                    hayvan: { rawAnswer: 'Aslan', normalized: 'ASLAN', accepted: true, source: 'auto' }, // only one -> 20
                    bitki: empty,
                    esya: empty,
                    ulke: empty,
                },
            },
            {
                userId: 'u2',
                displayName: 'Ayşe',
                validated: {
                    isim: { rawAnswer: 'Ahmet', normalized: 'AHMET', accepted: true, source: 'auto' }, // duplicate -> 5
                    sehir: { rawAnswer: 'Adana', normalized: 'ADANA', accepted: true, source: 'auto' }, // unique among 2 -> 10
                    hayvan: { rawAnswer: 'Bizon', normalized: 'BİZON', accepted: false, source: 'auto' }, // rejected -> 0
                    bitki: empty,
                    esya: empty,
                    ulke: empty,
                },
            },
        ]);

        expect(result[0].roundScore).toBe(35);
        expect(result[1].roundScore).toBe(15);
    });
});
