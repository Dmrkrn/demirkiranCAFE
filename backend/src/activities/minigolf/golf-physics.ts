import { GolfCourse, GolfMovingWall, GolfRect } from './courses';

export interface SimBall {
    userId: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    lastSafeX: number;
    lastSafeY: number;
    holed: boolean;
    holeStrokes: number;
    disconnected: boolean;
}

export interface PhysicsEvent {
    type: 'wall' | 'bumper' | 'ball' | 'splash' | 'hole' | 'boost';
    x: number;
    y: number;
    userId?: string;
    color?: string;
}

export const BALL_R = 10;
export const MAX_SPEED = 780;
const WALL_PAD = 16;

function inRect(x: number, y: number, r: GolfRect): boolean {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function getMovingWallRect(mw: GolfMovingWall, elapsedMs: number): GolfRect {
    const phase = ((elapsedMs / mw.periodMs) + (mw.phaseOffset || 0)) * Math.PI * 2;
    const offset = Math.sin(phase);
    return {
        x: mw.x + mw.dx * offset,
        y: mw.y + mw.dy * offset,
        w: mw.w,
        h: mw.h,
    };
}

function collideRect(ball: SimBall, r: GolfRect, restitution = 0.84): boolean {
    const closestX = Math.max(r.x, Math.min(ball.x, r.x + r.w));
    const closestY = Math.max(r.y, Math.min(ball.y, r.y + r.h));
    const dx = ball.x - closestX;
    const dy = ball.y - closestY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= BALL_R * BALL_R) return false;

    const dist = Math.sqrt(distSq);
    if (dist === 0) {
        // İçeride kaldıysa en yakın kenardan dışarı it
        const left = ball.x - r.x;
        const right = (r.x + r.w) - ball.x;
        const top = ball.y - r.y;
        const bottom = (r.y + r.h) - ball.y;
        const minPen = Math.min(left, right, top, bottom);
        if (minPen === left) { ball.x = r.x - BALL_R; ball.vx = -Math.abs(ball.vx) * restitution; }
        else if (minPen === right) { ball.x = r.x + r.w + BALL_R; ball.vx = Math.abs(ball.vx) * restitution; }
        else if (minPen === top) { ball.y = r.y - BALL_R; ball.vy = -Math.abs(ball.vy) * restitution; }
        else { ball.y = r.y + r.h + BALL_R; ball.vy = Math.abs(ball.vy) * restitution; }
        return true;
    }
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = BALL_R - dist;
    ball.x += nx * overlap;
    ball.y += ny * overlap;

    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) {
        ball.vx = (ball.vx - 2 * dot * nx) * restitution;
        ball.vy = (ball.vy - 2 * dot * ny) * restitution;
    }
    return true;
}

/**
 * Eş zamanlı çoklu top fizik motoru (top-top elastik çarpışma, hareketli duvarlar, bumper, kum, su, boost).
 */
export function stepMultiBallPhysics(
    course: GolfCourse,
    balls: SimBall[],
    dt: number,
    elapsedMs: number,
    maxStrokes = 10,
): PhysicsEvent[] {
    const events: PhysicsEvent[] = [];
    const activeWalls: GolfRect[] = [
        ...course.walls,
        ...(course.movingWalls || []).map((mw) => getMovingWallRect(mw, elapsedMs)),
    ];

    // 1. Konum entegrasyonu ve çevre çarpışmaları
    for (const ball of balls) {
        if (ball.holed || ball.disconnected) continue;

        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;

        // Dış bordürler
        if (ball.x < WALL_PAD + BALL_R) {
            ball.x = WALL_PAD + BALL_R;
            ball.vx = Math.abs(ball.vx) * 0.84;
            events.push({ type: 'wall', x: ball.x, y: ball.y, userId: ball.userId });
        } else if (ball.x > course.width - WALL_PAD - BALL_R) {
            ball.x = course.width - WALL_PAD - BALL_R;
            ball.vx = -Math.abs(ball.vx) * 0.84;
            events.push({ type: 'wall', x: ball.x, y: ball.y, userId: ball.userId });
        }
        if (ball.y < WALL_PAD + BALL_R) {
            ball.y = WALL_PAD + BALL_R;
            ball.vy = Math.abs(ball.vy) * 0.84;
            events.push({ type: 'wall', x: ball.x, y: ball.y, userId: ball.userId });
        } else if (ball.y > course.height - WALL_PAD - BALL_R) {
            ball.y = course.height - WALL_PAD - BALL_R;
            ball.vy = -Math.abs(ball.vy) * 0.84;
            events.push({ type: 'wall', x: ball.x, y: ball.y, userId: ball.userId });
        }

        // Sabit ve hareketli duvarlar
        for (const w of activeWalls) {
            if (collideRect(ball, w, 0.84)) {
                events.push({ type: 'wall', x: ball.x, y: ball.y, userId: ball.userId });
            }
        }

        // Pinball tamponları
        for (const b of course.bumpers) {
            const dx = ball.x - b.x;
            const dy = ball.y - b.y;
            const dist = Math.hypot(dx, dy);
            const minD = b.r + BALL_R;
            if (dist < minD && dist > 0.001) {
                const nx = dx / dist;
                const ny = dy / dist;
                ball.x = b.x + nx * minD;
                ball.y = b.y + ny * minD;
                const dot = ball.vx * nx + ball.vy * ny;
                if (dot < 0) {
                    ball.vx = (ball.vx - 2 * dot * nx) * 1.18;
                    ball.vy = (ball.vy - 2 * dot * ny) * 1.18;
                    const spd = Math.hypot(ball.vx, ball.vy);
                    if (spd > MAX_SPEED * 1.15) {
                        const s = (MAX_SPEED * 1.15) / spd;
                        ball.vx *= s;
                        ball.vy *= s;
                    }
                    events.push({ type: 'bumper', x: b.x, y: b.y, userId: ball.userId });
                }
            }
        }

        // Hızlandırıcı pedler
        for (const bp of course.boosts) {
            if (inRect(ball.x, ball.y, bp)) {
                ball.vx += bp.ax * 980 * dt;
                ball.vy += bp.ay * 980 * dt;
                if (Math.random() < 0.25) {
                    events.push({ type: 'boost', x: ball.x, y: ball.y, userId: ball.userId });
                }
            }
        }

        // Sürtünme
        const inSand = course.sand.some((s) => inRect(ball.x, ball.y, s));
        const dragPerSec = inSand ? 0.025 : 0.28; // üstel sürtünme (dt bağımsız)
        const damping = Math.pow(dragPerSec, dt);
        ball.vx *= damping;
        ball.vy *= damping;

        // Su engeli (+1 ceza vuruşu ve önceki güvenli noktaya dönüş)
        if (course.water.some((w) => inRect(ball.x, ball.y, w))) {
            events.push({ type: 'splash', x: ball.x, y: ball.y, userId: ball.userId });
            ball.x = ball.lastSafeX;
            ball.y = ball.lastSafeY;
            ball.vx = 0;
            ball.vy = 0;
            ball.holeStrokes = Math.min(maxStrokes, ball.holeStrokes + 1);
            if (ball.holeStrokes >= maxStrokes) {
                ball.holed = true;
            }
            continue;
        }

        // Delik kontrolü
        const cdist = Math.hypot(ball.x - course.cup.x, ball.y - course.cup.y);
        const speed = Math.hypot(ball.vx, ball.vy);
        if (cdist <= course.cup.r + 3 && speed < 560) {
            ball.x = course.cup.x;
            ball.y = course.cup.y;
            ball.vx = 0;
            ball.vy = 0;
            ball.holed = true;
            events.push({ type: 'hole', x: course.cup.x, y: course.cup.y, userId: ball.userId });
            continue;
        }

        if (speed < 10) {
            ball.vx = 0;
            ball.vy = 0;
        }
    }

    // 2. Top-Top Elastik Çarpışma (oyuncular birbirine çarpsın!)
    const minDist = BALL_R * 2;
    for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (a.holed || a.disconnected) continue;
        for (let j = i + 1; j < balls.length; j++) {
            const b = balls[j];
            if (b.holed || b.disconnected) continue;

            // En az bir top vuruş yapmış olmalı (başlangıç tee pozisyonunda itişmeyi önle)
            if (a.holeStrokes === 0 && b.holeStrokes === 0) continue;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy;
            if (distSq >= minDist * minDist || distSq < 0.0001) continue;

            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) * 0.5;

            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;
            if (velAlongNormal > 0) continue; // zaten uzaklaşıyorlar

            const restitution = 0.92;
            const impulse = (-(1 + restitution) * velAlongNormal) / 2;
            const ix = impulse * nx;
            const iy = impulse * ny;

            a.vx -= ix;
            a.vy -= iy;
            b.vx += ix;
            b.vy += iy;

            events.push({
                type: 'ball',
                x: (a.x + b.x) * 0.5,
                y: (a.y + b.y) * 0.5,
                userId: a.userId,
            });
        }
    }

    return events;
}
