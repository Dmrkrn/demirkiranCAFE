import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { isPokerSfxMuted, playCheckSfx, playChipSfx, playFoldSfx, playWinSfx, setPokerSfxMuted } from '../poker/pokerSfx';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import '../shared/activities-shared.css';
import './MiniGolfActivity.css';

interface GolfRect { x: number; y: number; w: number; h: number; }
interface GolfMovingWall extends GolfRect { dx: number; dy: number; periodMs: number; phaseOffset?: number; }
interface GolfBumper { x: number; y: number; r: number; }
interface GolfBoost { x: number; y: number; w: number; h: number; ax: number; ay: number; }

interface GolfCourse {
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

interface GolfPlayer {
    userId: string;
    displayName: string;
    color: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    holed: boolean;
    holeStrokes: number;
    scores: number[];
    totalStrokes: number;
    disconnected: boolean;
}

interface GolfSnapshot {
    roomId: string;
    phase: 'lobby' | 'playing' | 'hole_summary' | 'finished';
    hostUserId: string | null;
    holeIndex: number;
    totalHoles: number;
    course: GolfCourse;
    elapsedMs: number;
    holeDeadline: number | null;
    rushTriggered: boolean;
    players: GolfPlayer[];
}

interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    color: string;
    r: number;
}

interface Shockwave {
    x: number;
    y: number;
    r: number;
    life: number;
    color: string;
}

interface MiniGolfActivityProps {
    socket: any;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap: Record<string, boolean>;
    onBackToHub?: () => void;
    onExit: () => void;
}

export function MiniGolfActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap,
    onBackToHub,
    onExit,
}: MiniGolfActivityProps) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);

    const stateRef = useRef<GolfSnapshot | null>(null);
    const lastTickAtRef = useRef<number>(performance.now());
    const dragRef = useRef<{ active: boolean; x: number; y: number } | null>(null);
    const particlesRef = useRef<Particle[]>([]);
    const shockwavesRef = useRef<Shockwave[]>([]);
    const trailsRef = useRef<Record<string, Array<{ x: number; y: number }>>>({});

    const [state, setState] = useState<GolfSnapshot | null>(null);
    const [showScorecard, setShowScorecard] = useState(false);
    const [remainingSec, setRemainingSec] = useState(0);
    const [sfxMuted, setSfxMuted] = useState<boolean>(() => isPokerSfxMuted());
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const spawnParticles = (x: number, y: number, color: string, count: number, speed = 140) => {
        for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = speed * (0.35 + Math.random() * 0.75);
            particlesRef.current.push({
                x, y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 0.35 + Math.random() * 0.35,
                color,
                r: 2 + Math.random() * 2.5,
            });
        }
    };

    const showErr = (m: string) => {
        setErrorMsg(m);
        setTimeout(() => setErrorMsg((c) => (c === m ? null : c)), 2600);
    };

    useEffect(() => {
        if (!socket) return;
        const handleState = (next: GolfSnapshot) => {
            stateRef.current = next;
            lastTickAtRef.current = performance.now();
            setState(next);
            if (next.phase === 'playing') trailsRef.current = {};
            if (next.phase === 'finished') playWinSfx();
        };

        const handleTick = (payload: any) => {
            const curr = stateRef.current;
            if (!curr) return;
            const updatedPlayers = curr.players.map((p) => {
                const inc = payload.players.find((u: any) => u.userId === p.userId);
                return inc ? { ...p, ...inc } : p;
            });
            const merged: GolfSnapshot = {
                ...curr,
                elapsedMs: payload.elapsedMs,
                holeDeadline: payload.holeDeadline,
                rushTriggered: payload.rushTriggered,
                players: updatedPlayers,
            };
            stateRef.current = merged;
            lastTickAtRef.current = performance.now();

            // Efekt ve ses tetikleyicileri
            const evs: Array<{ type: string; x: number; y: number }> = payload.events || [];
            let playedWall = false;
            for (const ev of evs) {
                if (ev.type === 'hole') {
                    playWinSfx();
                    spawnParticles(ev.x, ev.y, '#facc15', 22, 190);
                    spawnParticles(ev.x, ev.y, '#4ade80', 14, 150);
                    shockwavesRef.current.push({ x: ev.x, y: ev.y, r: 10, life: 0, color: '#facc15' });
                } else if (ev.type === 'splash') {
                    playFoldSfx();
                    spawnParticles(ev.x, ev.y, '#7dd3fc', 18, 160);
                    shockwavesRef.current.push({ x: ev.x, y: ev.y, r: 8, life: 0, color: '#38bdf8' });
                } else if (ev.type === 'bumper') {
                    playChipSfx();
                    spawnParticles(ev.x, ev.y, '#f472b6', 10, 140);
                    shockwavesRef.current.push({ x: ev.x, y: ev.y, r: 22, life: 0, color: '#ec4899' });
                } else if (ev.type === 'ball') {
                    playChipSfx();
                    spawnParticles(ev.x, ev.y, '#fef08a', 8, 120);
                } else if (ev.type === 'wall' && !playedWall) {
                    playedWall = true;
                    spawnParticles(ev.x, ev.y, '#e2e8f0', 4, 80);
                }
            }

            setState(merged);
        };

        socket.on('minigolf:state', handleState);
        socket.on('minigolf:tick', handleTick);
        socket.emit('minigolf:join', { roomId, userId, displayName }, (res: any) => {
            if (res?.snapshot) handleState(res.snapshot);
        });
        return () => {
            socket.off('minigolf:state', handleState);
            socket.off('minigolf:tick', handleTick);
            socket.emit('minigolf:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    useEffect(() => {
        const dl = state?.holeDeadline;
        if (!dl) { setRemainingSec(0); return; }
        const tick = () => setRemainingSec(Math.max(0, Math.ceil((dl - Date.now()) / 1000)));
        tick();
        const id = window.setInterval(tick, 200);
        return () => window.clearInterval(id);
    }, [state?.holeDeadline]);

    // 60fps Yüksek Kalite Canvas Render + Yumuşak İnterpolasyon
    useEffect(() => {
        let rafId = 0;
        let lastFrame = performance.now();

        const draw = (now: number) => {
            const frameDt = Math.min(0.05, (now - lastFrame) / 1000);
            lastFrame = now;
            const canvas = canvasRef.current;
            const snap = stateRef.current;

            if (canvas && snap) {
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    const c = snap.course;
                    const dtSinceTick = Math.min(0.05, (now - lastTickAtRef.current) / 1000);
                    const elapsedMs = snap.elapsedMs + dtSinceTick * 1000;

                    ctx.clearRect(0, 0, c.width, c.height);

                    // Damalı çim doku
                    const tile = 42;
                    for (let y = 0; y < c.height; y += tile) {
                        for (let x = 0; x < c.width; x += tile) {
                            ctx.fillStyle = ((x / tile + y / tile) % 2 === 0) ? '#218358' : '#1b734d';
                            ctx.fillRect(x, y, tile, tile);
                        }
                    }

                    // Hafif vinyet
                    const vig = ctx.createRadialGradient(c.width / 2, c.height / 2, 180, c.width / 2, c.height / 2, 520);
                    vig.addColorStop(0, 'rgba(255,255,255,0.04)');
                    vig.addColorStop(1, 'rgba(0,0,0,0.28)');
                    ctx.fillStyle = vig;
                    ctx.fillRect(0, 0, c.width, c.height);

                    // Kum havuzları
                    for (const s of c.sand) {
                        ctx.fillStyle = '#e6c580';
                        ctx.beginPath();
                        ctx.roundRect(s.x, s.y, s.w, s.h, 16);
                        ctx.fill();
                        ctx.strokeStyle = '#c4984c';
                        ctx.lineWidth = 3;
                        ctx.stroke();
                    }

                    // Su alanları (dalgalı)
                    for (const w of c.water) {
                        ctx.save();
                        ctx.fillStyle = '#0284c7';
                        ctx.beginPath();
                        ctx.roundRect(w.x, w.y, w.w, w.h, 14);
                        ctx.fill();
                        ctx.clip();
                        ctx.strokeStyle = 'rgba(186,230,253,0.38)';
                        ctx.lineWidth = 2.5;
                        for (let r = 0; r < 3; r++) {
                            const wy = w.y + 24 + r * 32;
                            const shift = Math.sin(now / 420 + r) * 14;
                            ctx.beginPath();
                            ctx.moveTo(w.x + 8 + shift, wy);
                            ctx.quadraticCurveTo(w.x + w.w * 0.5 + shift, wy - 7, w.x + w.w - 8 + shift, wy);
                            ctx.stroke();
                        }
                        ctx.restore();
                        ctx.strokeStyle = '#38bdf8';
                        ctx.lineWidth = 2;
                        ctx.beginPath();
                        ctx.roundRect(w.x, w.y, w.w, w.h, 14);
                        ctx.stroke();
                    }

                    // Hızlandırıcı pedler
                    for (const bp of c.boosts) {
                        ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
                        ctx.beginPath();
                        ctx.roundRect(bp.x, bp.y, bp.w, bp.h, 8);
                        ctx.fill();
                        ctx.strokeStyle = '#facc15';
                        ctx.lineWidth = 2;
                        ctx.stroke();
                        ctx.fillStyle = `rgba(254, 240, 138, ${0.65 + 0.35 * Math.sin(now / 150)})`;
                        ctx.font = 'bold 20px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        const arrow = bp.ax > 0.3 ? '»' : bp.ax < -0.3 ? '«' : bp.ay < 0 ? '▲' : '▼';
                        ctx.fillText(arrow, bp.x + bp.w / 2, bp.y + bp.h / 2);
                    }

                    // Dış ahşap bordür
                    ctx.strokeStyle = '#4a311e';
                    ctx.lineWidth = 32;
                    ctx.strokeRect(0, 0, c.width, c.height);
                    ctx.strokeStyle = '#8b5e3c';
                    ctx.lineWidth = 5;
                    ctx.strokeRect(14, 14, c.width - 28, c.height - 28);

                    // İç sabit duvarlar
                    for (const wall of c.walls) {
                        ctx.fillStyle = 'rgba(0,0,0,0.28)';
                        ctx.beginPath();
                        ctx.roundRect(wall.x + 4, wall.y + 5, wall.w, wall.h, 6);
                        ctx.fill();

                        ctx.fillStyle = '#5c3c24';
                        ctx.beginPath();
                        ctx.roundRect(wall.x, wall.y, wall.w, wall.h, 6);
                        ctx.fill();
                        ctx.strokeStyle = '#a47148';
                        ctx.lineWidth = 2;
                        ctx.stroke();
                    }

                    // Hareketli engeller
                    for (const mw of c.movingWalls || []) {
                        const phase = ((elapsedMs / mw.periodMs) + (mw.phaseOffset || 0)) * Math.PI * 2;
                        const off = Math.sin(phase);
                        const mx = mw.x + mw.dx * off;
                        const my = mw.y + mw.dy * off;
                        ctx.fillStyle = '#ea580c';
                        ctx.beginPath();
                        ctx.roundRect(mx, my, mw.w, mw.h, 6);
                        ctx.fill();
                        ctx.strokeStyle = '#fed7aa';
                        ctx.lineWidth = 2.5;
                        ctx.stroke();
                    }

                    // Pinball tamponları
                    for (const b of c.bumpers) {
                        const grad = ctx.createRadialGradient(b.x - 5, b.y - 5, 3, b.x, b.y, b.r);
                        grad.addColorStop(0, '#fbcfe8');
                        grad.addColorStop(0.55, '#ec4899');
                        grad.addColorStop(1, '#9d174d');
                        ctx.beginPath();
                        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
                        ctx.fillStyle = grad;
                        ctx.fill();
                        ctx.lineWidth = 3;
                        ctx.strokeStyle = '#fff';
                        ctx.stroke();
                    }

                    // Şok dalgaları
                    shockwavesRef.current = shockwavesRef.current.filter((sw) => {
                        sw.life += frameDt;
                        if (sw.life > 0.45) return false;
                        const p = sw.life / 0.45;
                        ctx.strokeStyle = sw.color;
                        ctx.globalAlpha = 1 - p;
                        ctx.lineWidth = 3 * (1 - p);
                        ctx.beginPath();
                        ctx.arc(sw.x, sw.y, sw.r + p * 38, 0, Math.PI * 2);
                        ctx.stroke();
                        ctx.globalAlpha = 1;
                        return true;
                    });

                    // Tee
                    ctx.beginPath();
                    ctx.arc(c.start.x, c.start.y, 18, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(255,255,255,0.16)';
                    ctx.fill();

                    // Delik & Bayrak
                    ctx.beginPath();
                    ctx.arc(c.cup.x, c.cup.y, c.cup.r, 0, Math.PI * 2);
                    ctx.fillStyle = '#090e1a';
                    ctx.fill();
                    ctx.strokeStyle = '#f8fafc';
                    ctx.lineWidth = 2.5;
                    ctx.stroke();

                    ctx.strokeStyle = '#f8fafc';
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(c.cup.x, c.cup.y);
                    ctx.lineTo(c.cup.x, c.cup.y - 38);
                    ctx.stroke();
                    const waveFlag = Math.sin(now / 260) * 3;
                    ctx.fillStyle = '#ef4444';
                    ctx.beginPath();
                    ctx.moveTo(c.cup.x, c.cup.y - 38);
                    ctx.lineTo(c.cup.x + 24, c.cup.y - 30 + waveFlag);
                    ctx.lineTo(c.cup.x, c.cup.y - 21);
                    ctx.fill();

                    // Toplar + izler
                    for (const p of snap.players) {
                        if (p.holed || p.disconnected) continue;
                        const spd = Math.hypot(p.vx, p.vy);
                        const bx = p.x + p.vx * dtSinceTick * (spd > 1 ? 0.85 : 0);
                        const by = p.y + p.vy * dtSinceTick * (spd > 1 ? 0.85 : 0);

                        if (!trailsRef.current[p.userId]) trailsRef.current[p.userId] = [];
                        const tr = trailsRef.current[p.userId];
                        if (spd > 25) {
                            tr.push({ x: bx, y: by });
                            if (tr.length > 10) tr.shift();
                        } else if (tr.length > 0) {
                            tr.shift();
                        }
                        if (tr.length > 1) {
                            ctx.strokeStyle = p.color;
                            ctx.globalAlpha = 0.35;
                            ctx.lineWidth = 6;
                            ctx.lineCap = 'round';
                            ctx.beginPath();
                            ctx.moveTo(tr[0].x, tr[0].y);
                            for (let k = 1; k < tr.length; k++) ctx.lineTo(tr[k].x, tr[k].y);
                            ctx.stroke();
                            ctx.globalAlpha = 1;
                        }

                        // Gölge
                        ctx.beginPath();
                        ctx.ellipse(bx + 2, by + 4, 10, 7, 0, 0, Math.PI * 2);
                        ctx.fillStyle = 'rgba(0,0,0,0.32)';
                        ctx.fill();

                        // Kendi topun etrafında ince parıltı
                        if (p.userId === userId && spd < 12) {
                            ctx.beginPath();
                            ctx.arc(bx, by, 14 + Math.sin(now / 190) * 2, 0, Math.PI * 2);
                            ctx.strokeStyle = 'rgba(255,255,255,0.75)';
                            ctx.lineWidth = 2;
                            ctx.stroke();
                        }

                        // Top
                        ctx.beginPath();
                        ctx.arc(bx, by, 10, 0, Math.PI * 2);
                        ctx.fillStyle = p.color;
                        ctx.fill();
                        ctx.lineWidth = 2;
                        ctx.strokeStyle = '#0f172a';
                        ctx.stroke();

                        ctx.beginPath();
                        ctx.arc(bx - 3, by - 3, 2.8, 0, Math.PI * 2);
                        ctx.fillStyle = 'rgba(255,255,255,0.65)';
                        ctx.fill();

                        ctx.fillStyle = '#fff';
                        ctx.font = 'bold 11px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.shadowColor = 'rgba(0,0,0,0.8)';
                        ctx.shadowBlur = 4;
                        ctx.fillText(p.displayName.slice(0, 10), bx, by - 15);
                        ctx.shadowBlur = 0;
                    }

                    // Parçacıklar
                    particlesRef.current = particlesRef.current.filter((pt) => {
                        pt.life += frameDt;
                        if (pt.life >= pt.maxLife) return false;
                        pt.x += pt.vx * frameDt;
                        pt.y += pt.vy * frameDt;
                        pt.vx *= 0.94;
                        pt.vy *= 0.94;
                        ctx.globalAlpha = 1 - pt.life / pt.maxLife;
                        ctx.fillStyle = pt.color;
                        ctx.beginPath();
                        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.globalAlpha = 1;
                        return true;
                    });

                    // Sapan nişan çizgisi (eş zamanlı — topun duruyorsa hemen vur!)
                    const drag = dragRef.current;
                    if (drag?.active && snap.phase === 'playing') {
                        const me = snap.players.find((pl) => pl.userId === userId);
                        if (me && !me.holed && Math.hypot(me.vx, me.vy) < 12) {
                            const dx = me.x - drag.x;
                            const dy = me.y - drag.y;
                            const dist = Math.min(145, Math.hypot(dx, dy));
                            const angle = Math.atan2(dy, dx);
                            const power = dist / 145;

                            for (let d = 1; d <= 8; d++) {
                                const px = me.x + Math.cos(angle) * (d * dist * 0.22);
                                const py = me.y + Math.sin(angle) * (d * dist * 0.22);
                                ctx.beginPath();
                                ctx.arc(px, py, Math.max(2, 5.5 - d * 0.4), 0, Math.PI * 2);
                                ctx.fillStyle = power > 0.75 ? '#ef4444' : power > 0.45 ? '#facc15' : '#4ade80';
                                ctx.globalAlpha = 1 - d * 0.09;
                                ctx.fill();
                            }
                            ctx.globalAlpha = 1;

                            ctx.fillStyle = 'rgba(15,23,42,0.88)';
                            ctx.beginPath();
                            ctx.roundRect(me.x - 24, me.y + 15, 48, 17, 5);
                            ctx.fill();
                            ctx.fillStyle = '#fef08a';
                            ctx.font = 'bold 10px sans-serif';
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.fillText(`${Math.round(power * 100)}%`, me.x, me.y + 23.5);
                        }
                    }
                }
            }
            rafId = requestAnimationFrame(draw);
        };
        rafId = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(rafId);
    }, [userId]);

    const getCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * canvas.width,
            y: ((e.clientY - rect.top) / rect.height) * canvas.height,
        };
    };

    const me = state?.players.find((pl) => pl.userId === userId);
    const canShoot = Boolean(state && state.phase === 'playing' && me && !me.holed && Math.hypot(me.vx, me.vy) < 12);
    const isHost = Boolean(state && (!state.hostUserId || state.hostUserId === userId));
    const sortedPlayers = [...(state?.players || [])].sort((a, b) => a.totalStrokes - b.totalStrokes);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!canShoot) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const pos = getCanvasPos(e);
        dragRef.current = { active: true, x: pos.x, y: pos.y };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!dragRef.current?.active) return;
        const pos = getCanvasPos(e);
        dragRef.current = { active: true, x: pos.x, y: pos.y };
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag?.active || !me || !canShoot) return;
        const pos = getCanvasPos(e);
        const dx = me.x - pos.x;
        const dy = me.y - pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 10) return;
        playCheckSfx();
        socket?.emit('minigolf:shoot', { angle: Math.atan2(dy, dx), power: Math.min(1, dist / 145) }, (res: any) => {
            if (res && res.ok === false && res.error) showErr(res.error);
        });
    };

    return (
        <div className="mg-root" ref={rootRef}>
            <header className="mg-topbar">
                <div className="mg-top-left">
                    {onBackToHub && (
                        <button type="button" className="mg-pill-btn" onClick={onBackToHub}>
                            ← Oyunlar
                        </button>
                    )}
                    <span className="mg-badge">⛳</span>
                    <span className="mg-title">Mini Golf</span>
                    {state && (
                        <span className="mg-meta">
                            Delik {state.holeIndex + 1}/{state.totalHoles} · {state.course.name} (Par {state.course.par})
                        </span>
                    )}
                    {state?.phase === 'playing' && remainingSec > 0 && (
                        <span className={`mg-timer ${remainingSec <= 15 || state.rushTriggered ? 'urgent' : ''}`}>
                            ⏱ {remainingSec}s {state.rushTriggered ? '(Acele!)' : ''}
                        </span>
                    )}
                </div>

                <div className="mg-top-right">
                    <button type="button" className="mg-pill-btn" onClick={() => setShowScorecard((v) => !v)}>
                        📊 Skor
                    </button>
                    <button
                        type="button"
                        className="mg-icon-btn"
                        onClick={() => { const n = !sfxMuted; setSfxMuted(n); setPokerSfxMuted(n); }}
                    >
                        {sfxMuted ? '🔇' : '🔊'}
                    </button>
                    <button
                        type="button"
                        className="act-fs-btn"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                    >
                        {isFullscreen ? '🗗' : '⛶'}
                    </button>
                    <button type="button" className="mg-exit-btn" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {errorMsg && <div className="mg-toast">⚠️ {errorMsg}</div>}

            <div className="mg-players-strip">
                {state?.players.map((p) => {
                    const speaking = Boolean(speakingMap[p.userId] || speakingMap[p.displayName]);
                    return (
                        <div key={p.userId} className={`mg-player-chip ${p.holed ? 'holed' : ''}`}>
                            <span className="mg-ball-swatch" style={{ background: p.color }} />
                            <div className={`mg-avatar-ring ${speaking ? 'is-speaking' : ''}`}>
                                <Avatar name={p.displayName} size="sm" />
                            </div>
                            <span className="mg-p-name">
                                {p.displayName} {state.hostUserId === p.userId ? '👑' : ''}
                            </span>
                            <span className="mg-p-score">{p.totalStrokes} ({p.holeStrokes})</span>
                            {p.holed && state.phase === 'playing' && <span>🏁</span>}
                        </div>
                    );
                })}
            </div>

            <main className="mg-stage">
                <div className="mg-canvas-wrap">
                    <canvas
                        ref={canvasRef}
                        width={840}
                        height={500}
                        className={`mg-canvas ${canShoot ? 'aiming' : ''}`}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={() => { dragRef.current = null; }}
                    />

                    {state?.phase === 'lobby' && (
                        <div className="mg-overlay">
                            <div className="mg-overlay-card">
                                <h2>⛳ Eş Zamanlı Mini Golf (9 Delik)</h2>
                                <p>
                                    Sıra bekleme yok! Herkes aynı anda vurur, toplar birbirine çarpar!
                                    Hareketli kapılara, pembe tamponlara ve suya dikkat.
                                </p>
                                {isHost ? (
                                    <button type="button" className="mg-btn primary" onClick={() => socket?.emit('minigolf:start')}>
                                        👑 Oyunu Başlat
                                    </button>
                                ) : (
                                    <span className="mg-wait">Oyun sahibinin başlatması bekleniyor...</span>
                                )}
                            </div>
                        </div>
                    )}

                    {state?.phase === 'hole_summary' && (
                        <div className="mg-overlay">
                            <div className="mg-overlay-card">
                                <h3>Delik {state.holeIndex + 1} Tamamlandı!</h3>
                                <p>Sonraki delik birazdan başlıyor...</p>
                            </div>
                        </div>
                    )}

                    {state?.phase === 'finished' && (
                        <div className="mg-overlay">
                            <div className="mg-overlay-card">
                                <h2>🏆 9 Delik Tamamlandı!</h2>
                                <div className="mg-podium">
                                    {sortedPlayers.map((p, idx) => (
                                        <div key={p.userId} className="mg-podium-row">
                                            <span>{idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}</span>
                                            <span className="mg-ball-swatch" style={{ background: p.color }} />
                                            <strong>{p.displayName}</strong>
                                            <span>{p.totalStrokes} vuruş</span>
                                        </div>
                                    ))}
                                </div>
                                {isHost && (
                                    <button type="button" className="mg-btn primary" onClick={() => socket?.emit('minigolf:start')}>
                                        🔄 Tekrar Oyna
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {showScorecard && state && (
                        <div className="mg-scorecard">
                            <div className="mg-sc-head">
                                <strong>9 Delik Skor Tablosu</strong>
                                <button type="button" onClick={() => setShowScorecard(false)}>✕</button>
                            </div>
                            <table>
                                <thead>
                                    <tr>
                                        <th>Oyuncu</th>
                                        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((h) => <th key={h}>{h}</th>)}
                                        <th>Top</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedPlayers.map((p) => (
                                        <tr key={p.userId}>
                                            <td>{p.displayName}</td>
                                            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                                                <td key={i}>{p.scores[i] ?? '—'}</td>
                                            ))}
                                            <td><strong>{p.totalStrokes}</strong></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </main>

            <footer className="mg-footer">
                {canShoot
                    ? '🎯 Eş Zamanlı Mod · Topunu istediğin yöne geriye çekip fırlat!'
                    : me?.holed
                        ? '🏁 Deliğe soktun! Diğer oyuncular bekleniyor...'
                        : '⛳ Mini Golf · Eş Zamanlı 9 Delik Turnuva'}
            </footer>
        </div>
    );
}
