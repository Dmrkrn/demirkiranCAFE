import { GOLF_COURSES } from './courses';
import { BALL_R, SimBall, stepMultiBallPhysics } from './golf-physics';

describe('Mini Golf multi-ball simultaneous physics', () => {
    test('Elastic ball-to-ball collision transfers momentum to stationary ball', () => {
        const course = GOLF_COURSES[0];
        const a: SimBall = {
            userId: 'a',
            x: 200,
            y: 250,
            vx: 400,
            vy: 0,
            lastSafeX: 200,
            lastSafeY: 250,
            holed: false,
            holeStrokes: 1,
            disconnected: false,
        };
        const b: SimBall = {
            userId: 'b',
            x: 200 + BALL_R * 2 + 4,
            y: 250,
            vx: 0,
            vy: 0,
            lastSafeX: 200 + BALL_R * 2 + 4,
            lastSafeY: 250,
            holed: false,
            holeStrokes: 1,
            disconnected: false,
        };

        let hitBall = false;
        for (let i = 0; i < 10; i++) {
            const evs = stepMultiBallPhysics(course, [a, b], 1 / 90, i * 11);
            if (evs.some((e) => e.type === 'ball')) hitBall = true;
        }
        expect(hitBall).toBe(true);
        expect(b.vx).toBeGreaterThan(200);
        expect(a.vx).toBeLessThan(100);
    });

    test('Ball hitting water resets to lastSafePos and adds +1 penalty stroke', () => {
        const waterCourse = GOLF_COURSES[2]; // Hole 3 has water at x:310..460, y:75..195
        const ball: SimBall = {
            userId: 'a',
            x: 350,
            y: 120,
            vx: 100,
            vy: 0,
            lastSafeX: 100,
            lastSafeY: 250,
            holed: false,
            holeStrokes: 1,
            disconnected: false,
        };

        const evs = stepMultiBallPhysics(waterCourse, [ball], 1 / 90, 0);
        expect(evs.some((e) => e.type === 'splash')).toBe(true);
        expect(ball.x).toBe(100);
        expect(ball.y).toBe(250);
        expect(ball.vx).toBe(0);
        expect(ball.holeStrokes).toBe(2);
    });
});
