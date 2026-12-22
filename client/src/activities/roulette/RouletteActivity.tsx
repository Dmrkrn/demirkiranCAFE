import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import {
    isPokerSfxMuted,
    playCheckSfx,
    playChipSfx,
    playFlipSfx,
    playTurnWarnSfx,
    playWinSfx,
    setPokerSfxMuted,
} from '../poker/pokerSfx';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import '../shared/activities-shared.css';
import './RouletteActivity.css';

type RoulettePhase = 'waiting' | 'betting' | 'spinning' | 'payout';

type RouletteBetTarget =
    | { kind: 'straight'; number: number }
    | { kind: 'dozen'; dozen: 1 | 2 | 3 }
    | { kind: 'column'; column: 1 | 2 | 3 }
    | { kind: 'color'; color: 'red' | 'black' }
    | { kind: 'parity'; parity: 'even' | 'odd' }
    | { kind: 'half'; half: 'low' | 'high' };

type RouletteBet = RouletteBetTarget & { amount: number };

interface RoulettePlayerState {
    userId: string;
    displayName: string;
    color: string;
    chips: number;
    bets: RouletteBet[];
    lastBets: RouletteBet[];
    lastWin: number;
    lastNet: number;
    totalStaked: number;
    disconnected: boolean;
}

interface RouletteSnapshot {
    roomId: string;
    roundNumber: number;
    phase: RoulettePhase;
    hostUserId: string | null;
    phaseDeadline: number | null;
    spinId: number;
    winningNumber: number | null;
    history: number[];
    players: RoulettePlayerState[];
}

interface RouletteActivityProps {
    socket: Socket | null;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap?: Record<string, boolean>;
    onBackToHub: () => void;
    onExit: () => void;
}

const WHEEL_ORDER = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
    5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const RED_NUMBERS = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

const CHIP_DENOMS = [50, 100, 250, 500, 1000, 5000];
const SPIN_MS = 5500;
const SLICE = (Math.PI * 2) / 37;

const BOARD_ROWS: number[][] = [
    [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36],
    [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35],
    [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34],
];

function getNumberColor(n: number): 'green' | 'red' | 'black' {
    if (n === 0) return 'green';
    return RED_NUMBERS.has(n) ? 'red' : 'black';
}

function getBetKey(bet: RouletteBetTarget): string {
    switch (bet.kind) {
        case 'straight':
            return `straight:${bet.number}`;
        case 'dozen':
            return `dozen:${bet.dozen}`;
        case 'column':
            return `column:${bet.column}`;
        case 'color':
            return `color:${bet.color}`;
        case 'parity':
            return `parity:${bet.parity}`;
        case 'half':
            return `half:${bet.half}`;
    }
}

function isWinningBetKey(key: string, winNum: number | null): boolean {
    if (winNum === null) return false;
    if (key === `straight:${winNum}`) return true;
    if (winNum === 0) return false;
    const color = getNumberColor(winNum);
    if (key === `color:${color}`) return true;
    if (key === `parity:${winNum % 2 === 0 ? 'even' : 'odd'}`) return true;
    if (key === `half:${winNum <= 18 ? 'low' : 'high'}`) return true;
    if (key === `dozen:${Math.ceil(winNum / 12)}`) return true;
    const col = winNum % 3 === 0 ? 3 : winNum % 3;
    if (key === `column:${col}`) return true;
    return false;
}

function formatChips(n: number): string {
    if (n >= 1000 && n % 1000 === 0) return `${n / 1000}K`;
    return n.toLocaleString('tr-TR');
}

function drawWheelCanvas(
    ctx: CanvasRenderingContext2D,
    size: number,
    wheelAngle: number,
    ballAngle: number,
    ballRadiusRatio: number,
    highlightNumber: number | null,
    phase: RoulettePhase,
) {
    const cx = size / 2;
    const cy = size / 2;
    const outerR = size * 0.48;

    ctx.clearRect(0, 0, size, size);

    // Dış gölge
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#2c150b';
    ctx.fill();
    ctx.restore();

    // Maun dış çember
    const rimGrad = ctx.createRadialGradient(cx, cy, outerR * 0.84, cx, cy, outerR);
    rimGrad.addColorStop(0, '#5a2810');
    rimGrad.addColorStop(0.55, '#3b1909');
    rimGrad.addColorStop(0.9, '#7a3a18');
    rimGrad.addColorStop(1, '#261006');
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Dış altın halka
    ctx.beginPath();
    ctx.arc(cx, cy, outerR * 0.965, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
    ctx.lineWidth = Math.max(1.5, size * 0.008);
    ctx.stroke();

    // Top pisti (ahşap çanak)
    const trackR = outerR * 0.875;
    const trackGrad = ctx.createRadialGradient(cx, cy, trackR * 0.78, cx, cy, trackR);
    trackGrad.addColorStop(0, '#2a1208');
    trackGrad.addColorStop(0.7, '#4c2411');
    trackGrad.addColorStop(1, '#230f06');
    ctx.beginPath();
    ctx.arc(cx, cy, trackR, 0, Math.PI * 2);
    ctx.fillStyle = trackGrad;
    ctx.fill();

    // Altın elmas deflektörler
    for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const dx = cx + Math.cos(a) * (trackR * 0.945);
        const dy = cy + Math.sin(a) * (trackR * 0.945);
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(0, 3.2);
        ctx.lineTo(-5, 0);
        ctx.lineTo(0, -3.2);
        ctx.closePath();
        ctx.fillStyle = '#eab308';
        ctx.fill();
        ctx.restore();
    }

    // Dönen rotor
    const pocketOuterR = outerR * 0.78;
    const pocketInnerR = outerR * 0.53;
    const numR = (pocketOuterR + pocketInnerR) * 0.525;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(wheelAngle);

    // 37 cep çizimi
    for (let i = 0; i < 37; i++) {
        const num = WHEEL_ORDER[i];
        const centerA = -Math.PI / 2 + i * SLICE;
        const startA = centerA - SLICE / 2;
        const endA = centerA + SLICE / 2;
        const col = getNumberColor(num);
        const isWinner = highlightNumber === num && phase === 'payout';

        ctx.beginPath();
        ctx.moveTo(Math.cos(startA) * pocketInnerR, Math.sin(startA) * pocketInnerR);
        ctx.arc(0, 0, pocketOuterR, startA, endA);
        ctx.lineTo(Math.cos(endA) * pocketInnerR, Math.sin(endA) * pocketInnerR);
        ctx.arc(0, 0, pocketInnerR, endA, startA, true);
        ctx.closePath();

        if (isWinner) {
            ctx.fillStyle = '#facc15';
        } else if (col === 'green') {
            ctx.fillStyle = '#15803d';
        } else if (col === 'red') {
            ctx.fillStyle = '#b91c1c';
        } else {
            ctx.fillStyle = '#111827';
        }
        ctx.fill();

        ctx.strokeStyle = isWinner ? '#fef08a' : 'rgba(250, 204, 21, 0.75)';
        ctx.lineWidth = isWinner ? 2.2 : 1;
        ctx.stroke();

        // Cep içindeki sayı
        ctx.save();
        ctx.rotate(centerA + Math.PI / 2);
        ctx.fillStyle = isWinner ? '#111827' : '#f8fafc';
        ctx.font = `800 ${Math.max(9, Math.round(size * 0.036))}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(num), 0, -numR);
        ctx.restore();
    }

    // Altın iç halka
    ctx.beginPath();
    ctx.arc(0, 0, pocketInnerR, 0, Math.PI * 2);
    const coneGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, pocketInnerR);
    coneGrad.addColorStop(0, '#4f2712');
    coneGrad.addColorStop(0.6, '#2d1408');
    coneGrad.addColorStop(1, '#582911');
    ctx.fillStyle = coneGrad;
    ctx.fill();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Pirinç merkez kulesi (turret)
    const hubR = pocketInnerR * 0.62;
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    const hubGrad = ctx.createRadialGradient(-hubR * 0.25, -hubR * 0.25, 2, 0, 0, hubR);
    hubGrad.addColorStop(0, '#fef08a');
    hubGrad.addColorStop(0.35, '#d97706');
    hubGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = hubGrad;
    ctx.fill();

    // 4 pirinç kol
    for (let k = 0; k < 4; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI) / 2);
        ctx.beginPath();
        ctx.roundRect(-3.5, -hubR * 1.12, 7, hubR * 2.24, 3);
        ctx.fillStyle = '#fde68a';
        ctx.fill();
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, -hubR * 1.08, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();
        ctx.restore();
    }

    // Merkez kapak
    ctx.beginPath();
    ctx.arc(0, 0, hubR * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();

    // Üst işaretçi (ok)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR * 0.89);
    ctx.lineTo(cx - 7, cy - outerR * 0.99);
    ctx.lineTo(cx + 7, cy - outerR * 0.99);
    ctx.closePath();
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#422006';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Fildişi top
    const bR = outerR * ballRadiusRatio;
    const bx = cx + Math.cos(ballAngle) * bR;
    const by = cy + Math.sin(ballAngle) * bR;
    const ballSize = Math.max(5, size * 0.022);

    ctx.save();
    ctx.beginPath();
    ctx.arc(bx + 1.5, by + 2, ballSize, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();

    const ballGrad = ctx.createRadialGradient(
        bx - ballSize * 0.35,
        by - ballSize * 0.35,
        1,
        bx,
        by,
        ballSize,
    );
    ballGrad.addColorStop(0, '#ffffff');
    ballGrad.addColorStop(0.65, '#f1f5f9');
    ballGrad.addColorStop(1, '#94a3b8');
    ctx.beginPath();
    ctx.arc(bx, by, ballSize, 0, Math.PI * 2);
    ctx.fillStyle = ballGrad;
    ctx.fill();
    ctx.restore();
}

export function RouletteActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap = {},
    onBackToHub,
    onExit,
}: RouletteActivityProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);

    const [snap, setSnap] = useState<RouletteSnapshot | null>(null);
    const [selectedChip, setSelectedChip] = useState<number>(100);
    const [muted, setMuted] = useState<boolean>(() => isPokerSfxMuted());
    const [error, setError] = useState<string | null>(null);
    const [nowMs, setNowMs] = useState<number>(Date.now());

    // Animasyon durumu ref'leri
    const wheelAngleRef = useRef(0);
    const ballAngleRef = useRef(-Math.PI / 2);
    const ballRadiusRatioRef = useRef(0.835);
    const spinAnimRef = useRef<{
        spinId: number;
        startAt: number;
        duration: number;
        startWheel: number;
        targetWheel: number;
        startBall: number;
        targetBall: number;
    } | null>(null);
    const lastPhaseRef = useRef<RoulettePhase>('waiting');
    const lastWarnSecRef = useRef<number>(-1);
    const lastSpinIdRef = useRef<number>(0);

    // Bağlan & dinle
    useEffect(() => {
        if (!socket) return;
        const onState = (next: RouletteSnapshot) => {
            setSnap(next);
        };
        socket.on('roulette:state', onState);
        socket.emit('roulette:join', { roomId, userId, displayName }, (res?: { ok?: boolean; snapshot?: RouletteSnapshot }) => {
            if (res?.snapshot) setSnap(res.snapshot);
        });
        return () => {
            socket.off('roulette:state', onState);
            socket.emit('roulette:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    // Timer tick
    useEffect(() => {
        const id = setInterval(() => setNowMs(Date.now()), 200);
        return () => clearInterval(id);
    }, []);

    // Hata mesajı otomatik temizleme
    useEffect(() => {
        if (!error) return;
        const id = setTimeout(() => setError(null), 2600);
        return () => clearTimeout(id);
    }, [error]);

    // SFX ve dönüş animasyonu tetikleyici
    useEffect(() => {
        if (!snap) return;

        if (snap.phase === 'spinning' && snap.spinId !== lastSpinIdRef.current && snap.winningNumber !== null) {
            lastSpinIdRef.current = snap.spinId;
            const winIdx = WHEEL_ORDER.indexOf(snap.winningNumber);
            const idx = winIdx >= 0 ? winIdx : 0;

            const startWheel = wheelAngleRef.current;
            const targetWheel = startWheel + Math.PI * 2 * 4.2 + (idx * 0.03);
            const pocketWorldAngle = targetWheel - Math.PI / 2 + idx * SLICE;

            const startBall = ballAngleRef.current;
            // Top tekerleğin tersine dönsün ve tam kazanan cebe insin
            const baseTurns = Math.PI * 2 * 7;
            let targetBall = pocketWorldAngle;
            while (targetBall > startBall - baseTurns) {
                targetBall -= Math.PI * 2;
            }
            const startAt = snap.phaseDeadline ? snap.phaseDeadline - SPIN_MS : performance.now();
            // performance.now() ve Date.now() farkını normalize et
            const elapsedWall = Date.now() - startAt;
            const animStart = performance.now() - Math.max(0, Math.min(SPIN_MS - 300, elapsedWall));

            spinAnimRef.current = {
                spinId: snap.spinId,
                startAt: animStart,
                duration: SPIN_MS,
                startWheel,
                targetWheel,
                startBall,
                targetBall,
            };
            playFlipSfx();
        }

        if (snap.phase === 'payout' && lastPhaseRef.current !== 'payout') {
            const me = snap.players.find((p) => p.userId === userId);
            if (me && me.lastWin > 0) {
                playWinSfx();
            } else {
                playCheckSfx();
            }
        }
        lastPhaseRef.current = snap.phase;
    }, [snap, userId]);

    // Canvas animasyon döngüsü
    useEffect(() => {
        let rafId = 0;

        const render = () => {
            const canvas = canvasRef.current;
            if (canvas) {
                const size = Math.max(200, Math.round(canvas.clientWidth || 360));
                const dpr = Math.min(window.devicePixelRatio || 1, 2);
                const targetW = Math.round(size * dpr);
                if (canvas.width !== targetW || canvas.height !== targetW) {
                    canvas.width = targetW;
                    canvas.height = targetW;
                }
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.save();
                    ctx.scale(dpr, dpr);

                    const anim = spinAnimRef.current;
                    if (snap?.phase === 'spinning' && anim) {
                        const t = Math.max(0, Math.min(1, (performance.now() - anim.startAt) / anim.duration));
                        const wheelEase = 1 - Math.pow(1 - t, 3.3);
                        const ballEase = 1 - Math.pow(1 - t, 4.1);
                        wheelAngleRef.current = anim.startWheel + (anim.targetWheel - anim.startWheel) * wheelEase;
                        ballAngleRef.current = anim.startBall + (anim.targetBall - anim.startBall) * ballEase;

                        // Top önce dış pistte dönsün, sonra cebe düşüp hafif seksin
                        if (t < 0.62) {
                            ballRadiusRatioRef.current = 0.835;
                        } else if (t < 0.88) {
                            const dt = (t - 0.62) / 0.26;
                            const dropEase = dt * dt;
                            ballRadiusRatioRef.current = 0.835 - (0.835 - 0.635) * dropEase;
                        } else {
                            const bt = (t - 0.88) / 0.12;
                            const bounce = Math.sin(bt * Math.PI * 2.5) * (1 - bt) * 0.025;
                            ballRadiusRatioRef.current = 0.635 + Math.abs(bounce);
                        }
                    } else if (snap?.phase === 'payout' && snap.winningNumber !== null) {
                        const winIdx = WHEEL_ORDER.indexOf(snap.winningNumber);
                        if (winIdx >= 0) {
                            ballAngleRef.current = wheelAngleRef.current - Math.PI / 2 + winIdx * SLICE;
                        }
                        ballRadiusRatioRef.current = 0.635;
                    } else {
                        // Bekleme / bahis sırasında zarif yavaş dönme
                        wheelAngleRef.current += 0.0022;
                        ballAngleRef.current -= 0.0045;
                        ballRadiusRatioRef.current = 0.835;
                    }

                    drawWheelCanvas(
                        ctx,
                        size,
                        wheelAngleRef.current,
                        ballAngleRef.current,
                        ballRadiusRatioRef.current,
                        snap?.winningNumber ?? null,
                        snap?.phase ?? 'waiting',
                    );
                    ctx.restore();
                }
            }
            rafId = requestAnimationFrame(render);
        };

        rafId = requestAnimationFrame(render);
        return () => cancelAnimationFrame(rafId);
    }, [snap?.phase, snap?.winningNumber]);

    const me = useMemo(
        () => snap?.players.find((p) => p.userId === userId) || null,
        [snap, userId],
    );
    const isHost = Boolean(snap?.hostUserId && snap.hostUserId === userId);
    const remainingSec = snap?.phaseDeadline
        ? Math.max(0, Math.ceil((snap.phaseDeadline - nowMs) / 1000))
        : 0;

    // Son 5 saniye uyarı sesi
    useEffect(() => {
        if (snap?.phase === 'betting' && remainingSec > 0 && remainingSec <= 5 && remainingSec !== lastWarnSecRef.current) {
            lastWarnSecRef.current = remainingSec;
            playTurnWarnSfx();
        }
        if (snap?.phase !== 'betting') {
            lastWarnSecRef.current = -1;
        }
    }, [snap?.phase, remainingSec]);

    // Her hücredeki toplam bahisleri grupla
    const cellBetsMap = useMemo(() => {
        const map = new Map<string, Array<{ userId: string; color: string; amount: number; isMe: boolean }>>();
        if (!snap) return map;
        for (const p of snap.players) {
            const perKey = new Map<string, number>();
            for (const b of p.bets) {
                const k = getBetKey(b);
                perKey.set(k, (perKey.get(k) || 0) + b.amount);
            }
            for (const [k, amount] of perKey.entries()) {
                const list = map.get(k) || [];
                list.push({ userId: p.userId, color: p.color, amount, isMe: p.userId === userId });
                map.set(k, list);
            }
        }
        return map;
    }, [snap, userId]);

    const emitAck = useCallback((event: string, payload?: any, onOk?: () => void) => {
        if (!socket) return;
        const cb = (res?: { ok?: boolean; error?: string }) => {
            if (res && res.ok === false && res.error) {
                setError(res.error);
            } else if (res?.ok) {
                onOk?.();
            }
        };
        if (payload === undefined) socket.emit(event, cb);
        else socket.emit(event, payload, cb);
    }, [socket]);

    const placeBet = (betNoAmt: RouletteBetTarget) => {
        if (!snap || snap.phase !== 'betting') {
            setError('Şu an bahis alınmıyor.');
            return;
        }
        const bet = { ...betNoAmt, amount: selectedChip } as RouletteBet;
        emitAck('roulette:place-bet', bet, () => playChipSfx());
    };

    const toggleMute = () => {
        const next = !muted;
        setMuted(next);
        setPokerSfxMuted(next);
    };

    const renderChipsOnCell = (key: string) => {
        const stacks = cellBetsMap.get(key);
        if (!stacks || stacks.length === 0) return null;
        return (
            <div className="rl-chip-stacks">
                {stacks.slice(0, 3).map((s) => (
                    <span
                        key={s.userId}
                        className={`rl-mini-chip ${s.isMe ? 'mine' : ''}`}
                        style={{ backgroundColor: s.color }}
                        title={`${formatChips(s.amount)}`}
                    >
                        {formatChips(s.amount)}
                    </span>
                ))}
                {stacks.length > 3 && <span className="rl-chip-more">+{stacks.length - 3}</span>}
            </div>
        );
    };

    const phaseText =
        !snap ? 'Bağlanıyor...'
            : snap.phase === 'waiting' ? 'Lobi'
                : snap.phase === 'betting' ? `Bahisler · ${remainingSec}s`
                    : snap.phase === 'spinning' ? 'Çark Dönüyor...'
                        : `Sonuç: ${snap.winningNumber ?? '-'}`;

    const winColor = snap?.winningNumber !== null && snap?.winningNumber !== undefined
        ? getNumberColor(snap.winningNumber)
        : null;

    return (
        <div ref={rootRef} className="rl-root">
            {/* Üst Kontrol Barı */}
            <header className="rl-topbar">
                <div className="rl-top-left">
                    <button type="button" className="rl-btn-ghost" onClick={onBackToHub}>
                        ← Oyunlar
                    </button>
                    <div className="rl-title-badge">
                        <span className="rl-title-icon">🎡</span>
                        <span className="rl-title-text">Rulet</span>
                        <span className="rl-title-sub">Avrupa</span>
                    </div>
                    <span className={`rl-phase-pill phase-${snap?.phase ?? 'waiting'} ${snap?.phase === 'betting' && remainingSec <= 5 ? 'urgent' : ''}`}>
                        {phaseText}
                    </span>
                </div>

                <div className="rl-top-right">
                    <button
                        type="button"
                        className="rl-btn-icon"
                        onClick={toggleMute}
                        title={muted ? 'Sesleri Aç' : 'Sesleri Kapat'}
                    >
                        {muted ? '🔇' : '🔊'}
                    </button>
                    <button
                        type="button"
                        className="act-fs-btn"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran'}
                    >
                        {isFullscreen ? '🗗' : '⛶'}
                    </button>
                    <button type="button" className="rl-btn-exit" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {/* Son 14 Çıkan Sayı + Oyuncular Şeridi */}
            <div className="rl-subbar">
                <div className="rl-history-group">
                    <span className="rl-history-label">SON SAYILAR</span>
                    <div className="rl-history-list">
                        {snap && snap.history.length > 0 ? (
                            snap.history.map((num, idx) => (
                                <span
                                    key={`${num}-${idx}`}
                                    className={`rl-hist-dot col-${getNumberColor(num)} ${idx === 0 ? 'latest' : ''}`}
                                >
                                    {num}
                                </span>
                            ))
                        ) : (
                            <span className="rl-hist-empty">Henüz çevrilmedi</span>
                        )}
                    </div>
                </div>
                {error && <span className="rl-toast-err">⚠ {error}</span>}
                {snap && snap.players.length > 0 && (
                    <div className="rl-players-inline">
                        {snap.players.map((p) => {
                            const isSpeaking = Boolean(speakingMap[p.userId]);
                            const isPlayerHost = p.userId === snap.hostUserId;
                            return (
                                <div
                                    key={p.userId}
                                    className={`rl-player-pill ${p.userId === userId ? 'me' : ''} ${p.disconnected ? 'offline' : ''}`}
                                >
                                    <span
                                        className={`rl-p-avatar ${isSpeaking ? 'speaking' : ''}`}
                                        style={{ backgroundColor: p.color }}
                                    >
                                        {(p.displayName || 'O').slice(0, 1).toUpperCase()}
                                    </span>
                                    <span className="rl-p-name">
                                        {isPlayerHost && '👑 '}
                                        {p.displayName}
                                    </span>
                                    <span className="rl-p-chips">🪙 {p.chips.toLocaleString('tr-TR')}</span>
                                    {p.totalStaked > 0 && (
                                        <span className="rl-p-stake">-{formatChips(p.totalStaked)}</span>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Ana Sahne: Çark + Bahis Masası */}
            <div className="rl-stage">
            <div className="rl-main">
                {/* Sol: Çark ve Kazanan Göstergesi */}
                <div className="rl-wheel-col">
                    <div className="rl-wheel-wrap">
                        <canvas ref={canvasRef} className="rl-wheel-canvas" />
                        {snap?.phase === 'payout' && snap.winningNumber !== null && (
                            <div className={`rl-win-banner col-${winColor}`}>
                                <span className="rl-win-num">{snap.winningNumber}</span>
                                <span className="rl-win-label">
                                    {winColor === 'green' ? 'YEŞİL' : winColor === 'red' ? 'KIRMIZI' : 'SİYAH'}
                                </span>
                                {me && me.totalStaked > 0 && (
                                    <span className={`rl-win-net ${me.lastNet >= 0 ? 'pos' : 'neg'}`}>
                                        {me.lastNet >= 0 ? `+${me.lastNet.toLocaleString('tr-TR')}` : me.lastNet.toLocaleString('tr-TR')}
                                    </span>
                                )}
                            </div>
                        )}
                        {snap?.phase === 'waiting' && (
                            <div className="rl-lobby-overlay">
                                <div className="rl-lobby-title">Masa Hazır</div>
                                <div className="rl-lobby-sub">
                                    {isHost
                                        ? 'Bahisleri başlatmak için butona bas.'
                                        : 'Oyun sahibinin başlatması bekleniyor...'}
                                </div>
                                {isHost && (
                                    <button
                                        type="button"
                                        className="rl-start-btn"
                                        onClick={() => emitAck('roulette:start')}
                                    >
                                        👑 Oyunu Başlat
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* Sağ: Avrupa Rulet Bahis Masası */}
                <div className="rl-board-col">
                    <div className={`rl-felt ${snap?.phase === 'betting' ? 'open' : 'locked'}`}>
                        <div className="rl-unified-grid">
                            {/* 0 (Yeşil) */}
                            <button
                                type="button"
                                style={{ gridColumn: '1', gridRow: '1 / span 3' }}
                                className={`rl-cell rl-zero ${snap?.phase === 'payout' && isWinningBetKey('straight:0', snap.winningNumber) ? 'winner' : ''}`}
                                onClick={() => placeBet({ kind: 'straight', number: 0 })}
                            >
                                <span>0</span>
                                {renderChipsOnCell('straight:0')}
                            </button>

                            {/* 1..36 + 2:1 sütunlar */}
                            {BOARD_ROWS.map((row, rowIdx) => {
                                const colNum = (3 - rowIdx) as 1 | 2 | 3;
                                const colKey = `column:${colNum}`;
                                const gridRow = String(rowIdx + 1);
                                return (
                                    <React.Fragment key={rowIdx}>
                                        {row.map((num, colIdx) => {
                                            const key = `straight:${num}`;
                                            const isWin = snap?.phase === 'payout' && isWinningBetKey(key, snap.winningNumber);
                                            return (
                                                <button
                                                    key={num}
                                                    type="button"
                                                    style={{ gridColumn: String(colIdx + 2), gridRow }}
                                                    className={`rl-cell rl-num col-${getNumberColor(num)} ${isWin ? 'winner' : ''}`}
                                                    onClick={() => placeBet({ kind: 'straight', number: num })}
                                                >
                                                    <span>{num}</span>
                                                    {renderChipsOnCell(key)}
                                                </button>
                                            );
                                        })}
                                        <button
                                            type="button"
                                            style={{ gridColumn: '14', gridRow }}
                                            className={`rl-cell rl-col-bet ${snap?.phase === 'payout' && isWinningBetKey(colKey, snap.winningNumber) ? 'winner' : ''}`}
                                            onClick={() => placeBet({ kind: 'column', column: colNum })}
                                        >
                                            <span>2:1</span>
                                            {renderChipsOnCell(colKey)}
                                        </button>
                                    </React.Fragment>
                                );
                            })}

                            {/* Düzineler */}
                            {([
                                { d: 1 as const, label: '1–12' },
                                { d: 2 as const, label: '13–24' },
                                { d: 3 as const, label: '25–36' },
                            ]).map(({ d, label }, idx) => {
                                const key = `dozen:${d}`;
                                const isWin = snap?.phase === 'payout' && isWinningBetKey(key, snap.winningNumber);
                                return (
                                    <button
                                        key={d}
                                        type="button"
                                        style={{ gridColumn: `${2 + idx * 4} / span 4`, gridRow: '4' }}
                                        className={`rl-cell rl-outside ${isWin ? 'winner' : ''}`}
                                        onClick={() => placeBet({ kind: 'dozen', dozen: d })}
                                    >
                                        <span>{label}</span>
                                        {renderChipsOnCell(key)}
                                    </button>
                                );
                            })}

                            {/* Dış Bahisler (1:1) */}
                            {([
                                { bet: { kind: 'half' as const, half: 'low' as const }, label: '1–18', cls: '' },
                                { bet: { kind: 'parity' as const, parity: 'even' as const }, label: 'ÇİFT', cls: '' },
                                { bet: { kind: 'color' as const, color: 'red' as const }, label: 'KIRMIZI', cls: 'col-red' },
                                { bet: { kind: 'color' as const, color: 'black' as const }, label: 'SİYAH', cls: 'col-black' },
                                { bet: { kind: 'parity' as const, parity: 'odd' as const }, label: 'TEK', cls: '' },
                                { bet: { kind: 'half' as const, half: 'high' as const }, label: '19–36', cls: '' },
                            ]).map((item, idx) => {
                                const key = getBetKey(item.bet);
                                const isWin = snap?.phase === 'payout' && isWinningBetKey(key, snap.winningNumber);
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        style={{ gridColumn: `${2 + idx * 2} / span 2`, gridRow: '5' }}
                                        className={`rl-cell rl-outside ${item.cls} ${isWin ? 'winner' : ''}`}
                                        onClick={() => placeBet(item.bet)}
                                    >
                                        <span>{item.label}</span>
                                        {renderChipsOnCell(key)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Alt Aksiyon ve Çip Barı */}
                    <div className="rl-controls">
                        <div className="rl-chips-row">
                            {CHIP_DENOMS.map((denom) => (
                                <button
                                    key={denom}
                                    type="button"
                                    className={`rl-chip-btn denom-${denom} ${selectedChip === denom ? 'selected' : ''}`}
                                    onClick={() => setSelectedChip(denom)}
                                >
                                    {formatChips(denom)}
                                </button>
                            ))}
                        </div>

                        <div className="rl-actions-row">
                            <button
                                type="button"
                                className="rl-action-btn"
                                disabled={!me || me.bets.length === 0 || snap?.phase !== 'betting'}
                                onClick={() => emitAck('roulette:undo-bet', undefined, () => playCheckSfx())}
                            >
                                ↩ Geri Al
                            </button>
                            <button
                                type="button"
                                className="rl-action-btn"
                                disabled={!me || me.bets.length === 0 || snap?.phase !== 'betting'}
                                onClick={() => emitAck('roulette:clear-bets')}
                            >
                                ✕ Temizle
                            </button>
                            <button
                                type="button"
                                className="rl-action-btn"
                                disabled={!me || me.lastBets.length === 0 || snap?.phase !== 'betting'}
                                onClick={() => emitAck('roulette:repeat-bets', undefined, () => playChipSfx())}
                            >
                                ⟳ Tekrarla
                            </button>
                            {me && me.chips < 50 && snap?.phase !== 'spinning' && (
                                <button
                                    type="button"
                                    className="rl-rebuy-btn"
                                    onClick={() => emitAck('roulette:rebuy', undefined, () => playWinSfx())}
                                >
                                    🪙 Ücretsiz Rebuy
                                </button>
                            )}
                            {isHost && snap?.phase === 'betting' && (
                                <button
                                    type="button"
                                    className="rl-spin-btn"
                                    onClick={() => emitAck('roulette:spin-now')}
                                >
                                    🎡 Şimdi Çevir
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            </div>
        </div>
    );
}
