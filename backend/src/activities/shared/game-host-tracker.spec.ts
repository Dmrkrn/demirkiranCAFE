import { GameHostTracker } from './game-host-tracker';

describe('GameHostTracker (per-game first-joiner ownership)', () => {
    test('first user entering a game becomes host regardless of voice room order', () => {
        const pokerHost = new GameHostTracker();
        expect(pokerHost.getHostUserId()).toBeNull();
        expect(pokerHost.join('user-b')).toBe('user-b'); // user-a might have joined voice first
        expect(pokerHost.join('user-a')).toBe('user-b');
    });

    test('duplicate join by existing user does not change host order', () => {
        const tracker = new GameHostTracker();
        tracker.join('u1');
        tracker.join('u2');
        tracker.join('u1');
        expect(tracker.getHostUserId()).toBe('u1');
    });

    test('when host leaves, second joiner automatically becomes host', () => {
        const tracker = new GameHostTracker();
        tracker.join('u1');
        tracker.join('u2');
        tracker.join('u3');

        expect(tracker.syncWithActiveUserIds(['u2', 'u3'])).toBe('u2');
        expect(tracker.syncWithActiveUserIds(['u3'])).toBe('u3');
        expect(tracker.syncWithActiveUserIds([])).toBeNull();
    });

    test('two different games in the same room can have independent hosts', () => {
        const pokerTracker = new GameHostTracker();
        const chessTracker = new GameHostTracker();

        pokerTracker.join('alice');
        pokerTracker.join('bob');

        chessTracker.join('bob');
        chessTracker.join('alice');

        expect(pokerTracker.getHostUserId()).toBe('alice');
        expect(chessTracker.getHostUserId()).toBe('bob');
    });
});
