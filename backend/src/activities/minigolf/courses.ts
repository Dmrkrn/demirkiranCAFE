export interface GolfRect {
    x: number;
    y: number;
    w: number;
    h: number;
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
    sand: GolfRect[];
    water: GolfRect[];
    bumpers: GolfBumper[];
    boosts: GolfBoost[];
}

export const GOLF_WIDTH = 800;
export const GOLF_HEIGHT = 480;

export const GOLF_COURSES: GolfCourse[] = [
    {
        hole: 1, name: 'Başlangıç Yeşili', par: 2, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 110, y: 240 }, cup: { x: 690, y: 240, r: 15 },
        walls: [{ x: 380, y: 185, w: 30, h: 110 }],
        sand: [], water: [], bumpers: [], boosts: [],
    },
    {
        hole: 2, name: 'İkiz Tampon', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 100, y: 380 }, cup: { x: 700, y: 100, r: 15 },
        walls: [],
        sand: [{ x: 470, y: 200, w: 120, h: 90 }],
        water: [],
        bumpers: [{ x: 340, y: 240, r: 28 }, { x: 560, y: 120, r: 22 }],
        boosts: [],
    },
    {
        hole: 3, name: 'Göl Geçişi', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 90, y: 240 }, cup: { x: 710, y: 240, r: 15 },
        walls: [],
        sand: [],
        water: [{ x: 300, y: 80, w: 140, h: 110 }, { x: 300, y: 290, w: 140, h: 110 }],
        bumpers: [{ x: 560, y: 240, r: 24 }],
        boosts: [{ x: 180, y: 215, w: 70, h: 50, ax: 1, ay: 0 }],
    },
    {
        hole: 4, name: 'Zikzak Koridor', par: 4, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 90, y: 110 }, cup: { x: 710, y: 370, r: 15 },
        walls: [
            { x: 240, y: 20, w: 28, h: 290 },
            { x: 520, y: 170, w: 28, h: 290 },
        ],
        sand: [{ x: 320, y: 340, w: 130, h: 70 }],
        water: [], bumpers: [{ x: 390, y: 120, r: 22 }], boosts: [],
    },
    {
        hole: 5, name: 'Pinball Bahçesi', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 95, y: 240 }, cup: { x: 700, y: 240, r: 15 },
        walls: [],
        sand: [{ x: 520, y: 50, w: 120, h: 70 }, { x: 520, y: 360, w: 120, h: 70 }],
        water: [],
        bumpers: [
            { x: 280, y: 150, r: 26 },
            { x: 280, y: 330, r: 26 },
            { x: 400, y: 240, r: 30 },
            { x: 520, y: 175, r: 22 },
            { x: 520, y: 305, r: 22 },
        ],
        boosts: [],
    },
    {
        hole: 6, name: 'Hız Tüneli', par: 3, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 90, y: 400 }, cup: { x: 690, y: 85, r: 15 },
        walls: [{ x: 240, y: 140, w: 300, h: 26 }, { x: 240, y: 310, w: 300, h: 26 }],
        sand: [],
        water: [{ x: 320, y: 185, w: 140, h: 105 }],
        bumpers: [],
        boosts: [{ x: 110, y: 160, w: 55, h: 120, ax: 0, ay: -1 }, { x: 600, y: 200, w: 55, h: 120, ax: 0, ay: -1 }],
    },
    {
        hole: 7, name: 'Ada Vuruşu', par: 4, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 90, y: 240 }, cup: { x: 675, y: 240, r: 15 },
        walls: [{ x: 230, y: 110, w: 26, h: 90 }, { x: 230, y: 280, w: 26, h: 90 }],
        sand: [{ x: 330, y: 190, w: 120, h: 100 }],
        water: [{ x: 500, y: 40, w: 90, h: 140 }, { x: 500, y: 300, w: 90, h: 140 }],
        bumpers: [{ x: 630, y: 130, r: 22 }, { x: 630, y: 350, r: 22 }],
        boosts: [],
    },
    {
        hole: 8, name: 'Kale Duvarları', par: 4, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 90, y: 240 }, cup: { x: 710, y: 240, r: 15 },
        walls: [
            { x: 250, y: 120, w: 26, h: 240 },
            { x: 430, y: 20, w: 26, h: 170 },
            { x: 430, y: 290, w: 26, h: 170 },
            { x: 580, y: 155, w: 26, h: 170 },
        ],
        sand: [{ x: 300, y: 200, w: 100, h: 80 }],
        water: [],
        bumpers: [{ x: 660, y: 110, r: 20 }, { x: 660, y: 370, r: 20 }],
        boosts: [],
    },
    {
        hole: 9, name: 'Büyük Final', par: 5, width: GOLF_WIDTH, height: GOLF_HEIGHT,
        start: { x: 85, y: 410 }, cup: { x: 715, y: 80, r: 15 },
        walls: [
            { x: 200, y: 20, w: 26, h: 240 },
            { x: 410, y: 200, w: 26, h: 260 },
            { x: 590, y: 20, w: 26, h: 200 },
        ],
        sand: [{ x: 250, y: 330, w: 120, h: 80 }, { x: 470, y: 80, w: 90, h: 70 }],
        water: [{ x: 465, y: 260, w: 110, h: 120 }],
        bumpers: [{ x: 315, y: 145, r: 24 }, { x: 675, y: 260, r: 26 }],
        boosts: [{ x: 280, y: 230, w: 90, h: 42, ax: 1, ay: 0 }],
    },
];
