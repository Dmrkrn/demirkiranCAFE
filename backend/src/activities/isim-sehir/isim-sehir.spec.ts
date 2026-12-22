import { calculateRoundScores } from './isim-sehir.service';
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
});
