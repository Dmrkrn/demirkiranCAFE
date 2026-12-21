import { GolfCourse, GolfRect } from './courses';

export interface ShotSimResult {
    points: Array<[number, number]>;
    finalPos: { x: number; y: number };
    holed: boolean;
    splashed: boolean;
    bounced: boolean;
    boosted: boolean;
}

const BALL_R = 9;
const MAX_SPEED = 760;
const WALL_PAD = 16;

function inRect(x: number, y: number, r: GolfRect): boolean {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function collideRect(pos: { x: number; y: number }, vel: { x: number; y: number }, r: GolfRect): boolean {
    const closestX = Math.max(r.x, Math.min(pos.x, r.x + r.w));
    const closestY = Math.max(r.y, Math.min(pos.y, r.y + r.h));
    const dx = pos.x - closestX;
    const dy = pos.y - closestY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= BALL_R * BALL_R) return false;

    const dist = Math.sqrt(distSq);
    if (dist === 0) {
        vel.x = -vel.x * 0.8;
        vel.y = -vel.y * 0.8;
        return true;
    }
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = BALL_R - dist;
    pos.x += nx * overlap;
    pos.y += ny * overlap;

    const dot = vel.x * nx + vel.y * ny;
    if (dot < 0) {
        vel.x = (vel.x - 2 * dot * nx) * 0.82;
        vel.y = (vel.y - 2 * dot * ny) * 0.82;
    }
    return true;
}

export function simulateGolfShot(
    course: GolfCourse,
    startX: number,
    startY: number,
    angle: number,
    power: number,
): ShotSimResult {
    const clampedPower = Math.max(0.08, Math.min(1, power));
    const speed = clampedPower * MAX_SPEED;
    const pos = { x: startX, y: startY };
    const vel = { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed };
    const points: Array<[number, number]> = [[Math.round(pos.x), Math.round(pos.y)]];

    let holed = false;
    let splashed = false;
    let bounced = false;
    let boosted = false;

    const dt = 1 / 120;
    const maxSteps = 560;

    for (let step = 1; step <= maxSteps; step++) {
        pos.x += vel.x * dt;
        pos.y += vel.y * dt;

        // Dış kenar duvarları
        if (pos.x < WALL_PAD + BALL_R) { pos.x = WALL_PAD + BALL_R; vel.x = Math.abs(vel.x) * 0.82; bounced = true; }
        if (pos.x > course.width - WALL_PAD - BALL_R) { pos.x = course.width - WALL_PAD - BALL_R; vel.x = -Math.abs(vel.x) * 0.82; bounced = true; }
        if (pos.y < WALL_PAD + BALL_R) { pos.y = WALL_PAD + BALL_R; vel.y = Math.abs(vel.y) * 0.82; bounced = true; }
        if (pos.y > course.height - WALL_PAD - BALL_R) { pos.y = course.height - WALL_PAD - BALL_R; vel.y = -Math.abs(vel.y) * 0.82; bounced = true; }

        // İç duvarlar
        for (const w of course.walls) {
            if (collideRect(pos, vel, w)) bounced = true;
        }

        // Tamponlar (pinball bumpers)
        for (const b of course.bumpers) {
            const dx = pos.x - b.x;
            const dy = pos.y - b.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const minD = b.r + BALL_R;
            if (dist < minD && dist > 0.001) {
                const nx = dx / dist;
                const ny = dy / dist;
                pos.x = b.x + nx * minD;
                pos.y = b.y + ny * minD;
                const dot = vel.x * nx + vel.y * ny;
                if (dot < 0) {
                    vel.x = (vel.x - 2 * dot * nx) * 1.12;
                    vel.y = (vel.y - 2 * dot * ny) * 1.12;
                    const s = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
                    if (s > MAX_SPEED * 1.1) {
                        const scale = (MAX_SPEED * 1.1) / s;
                        vel.x *= scale;
                        vel.y *= scale;
                    }
                    bounced = true;
                }
            }
        }

        // Hızlandırıcı pedler
        for (const bp of course.boosts) {
            if (inRect(pos.x, pos.y, bp)) {
                vel.x += bp.ax * 950 * dt;
                vel.y += bp.ay * 950 * dt;
                boosted = true;
            }
        }

        // Sürtünme (kumda yüksek, çimde normal)
        const inSand = course.sand.some((s) => inRect(pos.x, pos.y, s));
        const friction = inSand ? 0.935 : 0.986;
        vel.x *= friction;
        vel.y *= friction;

        // Su engeli (top başa döner)
        if (course.water.some((w) => inRect(pos.x, pos.y, w))) {
            points.push([Math.round(pos.x), Math.round(pos.y)]);
            splashed = true;
            return {
                points,
                finalPos: { x: startX, y: startY },
                holed: false,
                splashed: true,
                bounced,
                boosted,
            };
        }

        // Delik kontrolü
        const cdx = pos.x - course.cup.x;
        const cdy = pos.y - course.cup.y;
        const cdist = Math.sqrt(cdx * cdx + cdy * cdy);
        const curSpeed = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
        if (cdist <= course.cup.r + 2 && curSpeed < 540) {
            points.push([course.cup.x, course.cup.y]);
            holed = true;
            return {
                points,
                finalPos: { x: course.cup.x, y: course.cup.y },
                holed: true,
                splashed: false,
                bounced,
                boosted,
            };
        }

        if (step % 8 === 0) {
            points.push([Math.round(pos.x), Math.round(pos.y)]);
        }

        if (curSpeed < 10) {
            break;
        }
    }

    const finalX = Math.round(pos.x);
    const finalY = Math.round(pos.y);
    points.push([finalX, finalY]);
    return {
        points,
        finalPos: { x: finalX, y: finalY },
        holed,
        splashed,
        bounced,
        boosted,
    };
}
