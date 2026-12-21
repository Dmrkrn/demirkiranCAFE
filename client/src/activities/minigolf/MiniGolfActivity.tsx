import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { isPokerSfxMuted, playCheckSfx, playChipSfx, playFoldSfx, playWinSfx, setPokerSfxMuted } from '../poker/pokerSfx';
import './MiniGolfActivity.css';

interface GolfRect { x: number; y: number; w: number; h: number; }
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
    players: GolfPlayer[];
    actingUserId: string | null;
    turnDeadline: number | null;
}

interface ShotAnim {
    playerId: string;
    color: string;
    points: Array<[number, number]>;
    startTime: number;
    durationMs: number;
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
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const animRef = useRef<ShotAnim | null>(null);
    const dragRef = useRef<{ active: boolean; x: number; y: number } | null>(null);
    const stateRef = useRef<GolfSnapshot | null>(null);

    const [state, setState] = useState<GolfSnapshot | null>(null);
    const [showScorecard, setShowScorecard] = useState(false);
    const [remainingSec, setRemainingSec] = useState(0);
    const [sfxMuted, setSfxMuted] = useState<boolean>(() => isPokerSfxMuted());
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    stateRef.current = state;

    const showErr = (m: string) => {
        setErrorMsg(m);
        setTimeout(() => setErrorMsg((c) => (c === m ? null : c)), 3000);
    };

    useEffect(() => {
        if (!socket) return;
        const handleState = (next: GolfSnapshot) => {
            setState(next);
            if (next.phase === 'finished') playWinSfx();
        };
        const handleShotAnim = (payload: any) => {
            const pts: Array<[number, number]> = payload.points || [];
            if (pts.length > 1) {
                animRef.current = {
                    playerId: payload.playerId,
                    color: payload.color,
                    points: pts,
                    startTime: performance.now(),
                    durationMs: Math.min(1800, Math.max(450, pts.length * 24)),
                };
            }
            if (payload.holed) playWinSfx();
            else if (payload.splashed) playFoldSfx();
            else if (payload.bounced) playChipSfx();
            else playCheckSfx();
        };
        socket.on('minigolf:state', handleState);
        socket.on('minigolf:shot-anim', handleShotAnim);
        socket.emit('minigolf:join', { roomId, userId, displayName }, (res: any) => {
            if (res?.snapshot) handleState(res.snapshot);
        });
        return () => {
            socket.off('minigolf:state', handleState);
            socket.off('minigolf:shot-anim', handleShotAnim);
            socket.emit('minigolf:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    useEffect(() => {
        const dl = state?.turnDeadline;
        if (!dl) { setRemainingSec(0); return; }
        const tick = () => setRemainingSec(Math.max(0, Math.ceil((dl - Date.now()) / 1000)));
        tick();
        const id = window.setInterval(tick, 200);
        return () => window.clearInterval(id);
    }, [state?.turnDeadline]);

    // 60fps Canvas Render Loop
    useEffect(() => {
        let rafId = 0;
        const draw = (now: number) => {
            const canvas = canvasRef.current;
            const snap = stateRef.current;
            if (canvas && snap) {
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    const c = snap.course;
                    ctx.clearRect(0, 0, c.width, c.height);

                    // Damalı çim zemin
                    const tile = 40;
                    for (let y = 0; y < c.height; y += tile) {
                        for (let x = 0; x < c.width; x += tile) {
                            ctx.fillStyle = ((x / tile + y / tile) % 2 === 0) ? '#1f7a53' : '#1b6d4a';
                            ctx.fillRect(x, y, tile, tile);
                        }
                    }

                    // Kum alanları
                    for (const s of c.sand) {
                        ctx.fillStyle = '#e5c17d';
                        ctx.beginPath();
                        ctx.roundRect(s.x, s.y, s.w, s.h, 14);
                        ctx.fill();
                        ctx.strokeStyle = '#c49b50';
                        ctx.lineWidth = 2;
                        ctx.stroke();
                    }

                    // Su alanları
                    for (const w of c.water) {
                        const wave = Math.sin(now / 500) * 6;
                        ctx.fillStyle = '#0ea5e9';
                        ctx.beginPath();
                        ctx.roundRect(w.x, w.y, w.w, w.h, 12);
                        ctx.fill();
                        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
                        ctx.lineWidth = 2;
                        ctx.beginPath();
                        ctx.moveTo(w.x + 14, w.y + w.h * 0.4 + wave * 0.25);
                        ctx.lineTo(w.x + w.w - 14, w.y + w.h * 0.4 - wave * 0.25);
                        ctx.stroke();
                    }

                    // Hızlandırıcı pedler
                    for (const bp of c.boosts) {
                        ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
                        ctx.fillRect(bp.x, bp.y, bp.w, bp.h);
                        ctx.strokeStyle = '#facc15';
                        ctx.lineWidth = 2;
                        ctx.strokeRect(bp.x, bp.y, bp.w, bp.h);
                        ctx.fillStyle = '#fef08a';
                        ctx.font = 'bold 18px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        const arrow = bp.ax > 0 ? '»' : bp.ax < 0 ? '«' : bp.ay < 0 ? '▲' : '▼';
                        ctx.fillText(arrow, bp.x + bp.w / 2, bp.y + bp.h / 2);
                    }

                    // Dış bordür duvarlar
                    ctx.strokeStyle = '#5c4028';
                    ctx.lineWidth = 32;
                    ctx.strokeRect(0, 0, c.width, c.height);
                    ctx.strokeStyle = '#8b623d';
                    ctx.lineWidth = 6;
                    ctx.strokeRect(14, 14, c.width - 28, c.height - 28);

                    // İç duvarlar
                    for (const wall of c.walls) {
                        ctx.fillStyle = '#4a321f';
                        ctx.beginPath();
                        ctx.roundRect(wall.x, wall.y, wall.w, wall.h, 6);
                        ctx.fill();
                        ctx.strokeStyle = '#8b623d';
                        ctx.lineWidth = 2;
                        ctx.stroke();
                    }

                    // Pinball Tamponları
                    for (const b of c.bumpers) {
                        ctx.beginPath();
                        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
                        ctx.fillStyle = '#ec4899';
                        ctx.fill();
                        ctx.lineWidth = 4;
                        ctx.strokeStyle = '#fbcfe8';
                        ctx.stroke();
                    }

                    // Tee (Başlangıç noktası)
                    ctx.beginPath();
                    ctx.arc(c.start.x, c.start.y, 13, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(255,255,255,0.22)';
                    ctx.fill();

                    // Delik & Bayrak
                    ctx.beginPath();
                    ctx.arc(c.cup.x, c.cup.y, c.cup.r, 0, Math.PI * 2);
                    ctx.fillStyle = '#0f172a';
                    ctx.fill();
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 2;
                    ctx.stroke();

                    ctx.strokeStyle = '#f8fafc';
                    ctx.lineWidth = 2.5;
                    ctx.beginPath();
                    ctx.moveTo(c.cup.x, c.cup.y);
                    ctx.lineTo(c.cup.x, c.cup.y - 36);
                    ctx.stroke();
                    ctx.fillStyle = '#ef4444';
                    ctx.beginPath();
                    ctx.moveTo(c.cup.x, c.cup.y - 36);
                    ctx.lineTo(c.cup.x + 22, c.cup.y - 28);
                    ctx.lineTo(c.cup.x, c.cup.y - 20);
                    ctx.fill();

                    // Aktif top animasyonu
                    const anim = animRef.current;
                    let animPos: { playerId: string; x: number; y: number } | null = null;
                    if (anim) {
                        const t = Math.min(1, (now - anim.startTime) / anim.durationMs);
                        const idx = Math.min(anim.points.length - 1, Math.floor(t * (anim.points.length - 1)));
                        animPos = { playerId: anim.playerId, x: anim.points[idx][0], y: anim.points[idx][1] };
                        if (t >= 1) animRef.current = null;
                    }

                    // Oyuncu topları
                    for (const p of snap.players) {
                        if (p.holed && (!animPos || animPos.playerId !== p.userId)) continue;
                        const bx = animPos?.playerId === p.userId ? animPos.x : p.x;
                        const by = animPos?.playerId === p.userId ? animPos.y : p.y;
                        const isActing = snap.phase === 'playing' && snap.actingUserId === p.userId;

                        if (isActing) {
                            ctx.beginPath();
                            ctx.arc(bx, by, 14 + Math.sin(now / 180) * 2, 0, Math.PI * 2);
                            ctx.strokeStyle = 'rgba(255,255,255,0.75)';
                            ctx.lineWidth = 2;
                            ctx.stroke();
                        }

                        ctx.beginPath();
                        ctx.arc(bx, by, 9, 0, Math.PI * 2);
                        ctx.fillStyle = p.color;
                        ctx.fill();
                        ctx.lineWidth = 2;
                        ctx.strokeStyle = '#0f172a';
                        ctx.stroke();

                        ctx.fillStyle = '#ffffff';
                        ctx.font = 'bold 11px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.fillText(p.displayName.slice(0, 10), bx, by - 14);
                    }

                    // Sapan (Slingshot) nişan çizgisi
                    const drag = dragRef.current;
                    if (drag?.active && snap.phase === 'playing' && snap.actingUserId === userId) {
                        const me = snap.players.find((pl) => pl.userId === userId);
                        if (me && !me.holed) {
                            const dx = me.x - drag.x;
                            const dy = me.y - drag.y;
                            const dist = Math.min(140, Math.sqrt(dx * dx + dy * dy));
                            const angle = Math.atan2(dy, dx);
                            const power = dist / 140;

                            ctx.save();
                            ctx.setLineDash([6, 6]);
                            ctx.strokeStyle = power > 0.75 ? '#ef4444' : power > 0.45 ? '#facc15' : '#4ade80';
                            ctx.lineWidth = 3;
                            ctx.beginPath();
                            ctx.moveTo(me.x, me.y);
                            ctx.lineTo(me.x + Math.cos(angle) * (dist * 1.45), me.y + Math.sin(angle) * (dist * 1.45));
                            ctx.stroke();
                            ctx.restore();

                            ctx.fillStyle = 'rgba(15,23,42,0.82)';
                            ctx.fillRect(me.x - 24, me.y + 15, 48, 16);
                            ctx.fillStyle = '#fef08a';
                            ctx.font = 'bold 10px sans-serif';
                            ctx.textAlign = 'center';
                            ctx.fillText(`${Math.round(power * 100)}%`, me.x, me.y + 23);
                        }
                    }
                }
            }
            rafId = requestAnimationFrame(draw);
        };
        rafId = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(rafId);
    }, [userId]);

    const getCanvasPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * canvas.width,
            y: ((e.clientY - rect.top) / rect.height) * canvas.height,
        };
    };

    const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
        if (!state || state.phase !== 'playing' || state.actingUserId !== userId) return;
        const pos = getCanvasPos(e);
        dragRef.current = { active: true, x: pos.x, y: pos.y };
    };

    const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
        if (!dragRef.current?.active) return;
        const pos = getCanvasPos(e);
        dragRef.current = { active: true, x: pos.x, y: pos.y };
    };

    const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag?.active || !state || state.phase !== 'playing' || state.actingUserId !== userId) return;
        const me = state.players.find((pl) => pl.userId === userId);
        if (!me || me.holed) return;
        const pos = getCanvasPos(e);
        const dx = me.x - pos.x;
        const dy = me.y - pos.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 10) return;
        const angle = Math.atan2(dy, dx);
        const power = Math.min(1, dist / 140);
        socket?.emit('minigolf:shoot', { angle, power }, (res: any) => {
            if (res && res.ok === false && res.error) showErr(res.error);
        });
    };

    const isHost = Boolean(state && (!state.hostUserId || state.hostUserId === userId));
    const isMyTurn = Boolean(state && state.phase === 'playing' && state.actingUserId === userId);
    const sortedPlayers = [...(state?.players || [])].sort((a, b) => a.totalStrokes - b.totalStrokes);

    return (
        <div className="mg-root">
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
                        <span className={`mg-timer ${remainingSec <= 6 ? 'urgent' : ''}`}>⏱ {remainingSec}s</span>
                    )}
                </div>

                <div className="mg-top-right">
                    <button type="button" className="mg-pill-btn" onClick={() => setShowScorecard((v) => !v)}>
                        📊 Skor Tablosu
                    </button>
                    <button
                        type="button"
                        className="mg-icon-btn"
                        onClick={() => { const n = !sfxMuted; setSfxMuted(n); setPokerSfxMuted(n); }}
                    >
                        {sfxMuted ? '🔇' : '🔊'}
                    </button>
                    <button type="button" className="mg-exit-btn" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {errorMsg && <div className="mg-toast">⚠️ {errorMsg}</div>}

            {/* Oyuncu şeridi (Konuşma halkalı) */}
            <div className="mg-players-strip">
                {state?.players.map((p) => {
                    const speaking = Boolean(speakingMap[p.userId] || speakingMap[p.displayName]);
                    const acting = state.phase === 'playing' && state.actingUserId === p.userId;
                    return (
                        <div key={p.userId} className={`mg-player-chip ${acting ? 'acting' : ''}`}>
                            <span className="mg-ball-swatch" style={{ background: p.color }} />
                            <div className={`mg-avatar-ring ${speaking ? 'is-speaking' : ''}`}>
                                <Avatar name={p.displayName} size="sm" />
                            </div>
                            <span className="mg-p-name">
                                {p.displayName} {state.hostUserId === p.userId ? '👑' : ''}
                            </span>
                            <span className="mg-p-score">{p.totalStrokes} vuruş</span>
                            {p.holed && state.phase === 'playing' && <span>🏁</span>}
                        </div>
                    );
                })}
            </div>

            <main className="mg-stage">
                <div className="mg-canvas-wrap">
                    <canvas
                        ref={canvasRef}
                        width={800}
                        height={480}
                        className={`mg-canvas ${isMyTurn ? 'aiming' : ''}`}
                        onMouseDown={handleMouseDown}
                        onMouseMove={handleMouseMove}
                        onMouseUp={handleMouseUp}
                        onMouseLeave={() => { dragRef.current = null; }}
                    />

                    {state?.phase === 'lobby' && (
                        <div className="mg-overlay">
                            <div className="mg-overlay-card">
                                <h2>⛳ Putt Party Mini Golf (9 Delik)</h2>
                                <p>Sıra sana geldiğinde topu geriye doğru çekip bırakarak vur! Kum yavaşlatır, su +1 ceza verir, pembe tamponlar fırlatır.</p>
                                {isHost ? (
                                    <button type="button" className="mg-btn primary" onClick={() => socket?.emit('minigolf:start')}>
                                        👑 Oyunu Başlat
                                    </button>
                                ) : (
                                    <span className="mg-wait">Oda sahibinin oyunu başlatması bekleniyor...</span>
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
                                            <span>#{idx + 1}</span>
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
                {isMyTurn
                    ? '🎯 Vuruş sırası sende! Fareyle topu ters yöne çekip bırak.'
                    : state?.phase === 'playing'
                        ? `⏳ Sıra: ${state.players.find((p) => p.userId === state.actingUserId)?.displayName || '...'}`
                        : '⛳ Mini Golf · 9 Delik Turnuva'}
            </footer>
        </div>
    );
}
