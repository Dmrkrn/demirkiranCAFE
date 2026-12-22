export interface GolfRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface GolfMovingWall extends GolfRect {
    dx: number;
    dy: number;
    periodMs: number;
    phaseOffset?: number;
}

export interface GolfBumper {
    x: number;
    y: number;
    r: number;
}

export interface GolfBoost {
    x: number;
    y: number;
    w: number;
    h: number;
    ax: number;
    ay: number;
}

export interface GolfCourse {
    hole: number;
    name: string;
    par: number;
    width: number;
    height: number;
    start: { x: number; y: number };
    cup: { x: number; y: number; r: number };
    walls: GolfRect[];
    movingWalls?: GolfMovingWall[];
    sand: GolfRect[];
    water: GolfRect[];
    bumpers: GolfBumper[];
    boosts: GolfBoost[];
}

export const GOLF_WIDTH = 840;
export const GOLF_HEIGHT = 500;

export function getSpawnPos(course: GolfCourse, playerIndex: number): { x: number; y: number } {
    if (playerIndex === 0) return { x: course.start.x, y: course.start.y };
    const angle = ((playerIndex - 1) / 7) * Math.PI * 2;
    const radius = 22;
    return {
        x: Math.max(40, Math.min(course.width - 40, Math.round(course.start.x + Math.cos(angle) * radius))),
        y: Math.max(40, Math.min(course.height - 40, Math.round(course.start.y + Math.sin(angle) * radius))),
    };
}

export const GOLF_COURSES: GolfCourse[] = [
    {
        hole: 1, name: 'Başlangıç Yeşili', par: 2, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 110, y: 250 }, cup: { x: 720, y: 250, r: 16 },
        walls: [{ x: 400, y: 185, w: 30, h: 130 }],
        sand: [{ x: 520, y: 195, w: 70, h: 110 }], water: [],
        bumpers: [{ x: 290, y: 120, r: 22 }, { x: 290, y: 380, r: 22 }],
        boosts: [],
    },
    {
        hole: 2, name: 'İkiz Tampon', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 105, y: 390 }, cup: { x: 730, y: 105, r: 16 },
        walls: [],
        sand: [{ x: 480, y: 210, w: 130, h: 95 }], water: [],
        bumpers: [{ x: 350, y: 250, r: 30 }, { x: 575, y: 130, r: 24 }, { x: 230, y: 150, r: 22 }],
        boosts: [{ x: 190, y: 355, w: 80, h: 46, ax: 1, ay: -0.3 }],
    },
    {
        hole: 3, name: 'Göl Geçişi', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 250 }, cup: { x: 740, y: 250, r: 16 },
        walls: [],
        sand: [],
        water: [{ x: 310, y: 75, w: 150, h: 120 }, { x: 310, y: 305, w: 150, h: 120 }],
        bumpers: [{ x: 580, y: 250, r: 26 }],
        boosts: [{ x: 185, y: 222, w: 85, h: 56, ax: 1, ay: 0 }],
    },
    {
        hole: 4, name: 'Zikzak Koridor', par: 4, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 110 }, cup: { x: 745, y: 390, r: 16 },
        walls: [
            { x: 250, y: 16, w: 28, h: 310 },
            { x: 545, y: 175, w: 28, h: 310 },
        ],
        sand: [{ x: 335, y: 355, w: 140, h: 75 }], water: [],
        bumpers: [{ x: 410, y: 125, r: 24 }, { x: 670, y: 130, r: 22 }],
        boosts: [],
    },
    {
        hole: 5, name: 'Pinball Bahçesi', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 250 }, cup: { x: 735, y: 250, r: 16 },
        walls: [],
        sand: [{ x: 530, y: 45, w: 130, h: 75 }, { x: 530, y: 380, w: 130, h: 75 }], water: [],
        bumpers: [
            { x: 285, y: 150, r: 26 },
            { x: 285, y: 350, r: 26 },
            { x: 420, y: 250, r: 32 },
            { x: 550, y: 175, r: 24 },
            { x: 550, y: 325, r: 24 },
        ],
        boosts: [],
    },
    {
        hole: 6, name: 'Hareketli Kapı', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 250 }, cup: { x: 740, y: 250, r: 16 },
        walls: [{ x: 270, y: 120, w: 26, h: 90 }, { x: 270, y: 290, w: 26, h: 90 }],
        movingWalls: [
            { x: 470, y: 185, w: 28, h: 130, dx: 0, dy: 115, periodMs: 3200 },
        ],
        sand: [],
        water: [{ x: 340, y: 35, w: 90, h: 80 }, { x: 340, y: 385, w: 90, h: 80 }],
        bumpers: [{ x: 615, y: 145, r: 22 }, { x: 615, y: 355, r: 22 }],
        boosts: [{ x: 165, y: 228, w: 68, h: 44, ax: 1, ay: 0 }],
    },
    {
        hole: 7, name: 'Ada Vuruşu', par: 4, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 250 }, cup: { x: 710, y: 250, r: 16 },
        walls: [{ x: 240, y: 110, w: 26, h: 95 }, { x: 240, y: 295, w: 26, h: 95 }],
        movingWalls: [
            { x: 400, y: 195, w: 24, h: 110, dx: 0, dy: 110, periodMs: 2800, phaseOffset: 0.4 },
        ],
        sand: [{ x: 320, y: 195, w: 60, h: 110 }],
        water: [{ x: 520, y: 40, w: 95, h: 145 }, { x: 520, y: 315, w: 95, h: 145 }],
        bumpers: [{ x: 665, y: 130, r: 22 }, { x: 665, y: 370, r: 22 }],
        boosts: [],
    },
    {
        hole: 8, name: 'Kale Duvarları', par: 4, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 250 }, cup: { x: 745, y: 250, r: 16 },
        walls: [
            { x: 255, y: 120, w: 26, h: 260 },
            { x: 590, y: 155, w: 26, h: 190 },
        ],
        movingWalls: [
            { x: 425, y: 165, w: 26, h: 165, dx: 0, dy: 130, periodMs: 3600 },
        ],
        sand: [{ x: 305, y: 205, w: 95, h: 90 }], water: [],
        bumpers: [{ x: 685, y: 115, r: 22 }, { x: 685, y: 385, r: 22 }],
        boosts: [],
    },
    {
        hole: 9, name: 'Büyük Final', par: 5, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 90, y: 425 }, cup: { x: 745, y: 80, r: 16 },
        walls: [
            { x: 205, y: 16, w: 26, h: 255 },
            { x: 420, y: 215, w: 26, h: 270 },
            { x: 615, y: 16, w: 26, h: 215 },
        ],
        movingWalls: [
            { x: 300, y: 265, w: 90, h: 24, dx: 45, dy: 0, periodMs: 2600 },
            { x: 505, y: 145, w: 26, h: 95, dx: 0, dy: 80, periodMs: 3000, phaseOffset: 0.5 },
        ],
        sand: [{ x: 245, y: 350, w: 125, h: 80 }],
        water: [{ x: 485, y: 290, w: 115, h: 120 }],
        bumpers: [{ x: 325, y: 145, r: 24 }, { x: 705, y: 270, r: 26 }],
        boosts: [{ x: 280, y: 310, w: 95, h: 36, ax: 1, ay: -0.25 }],
    },
];
