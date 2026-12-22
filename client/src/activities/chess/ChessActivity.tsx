import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { Avatar } from '../../components/Avatar';
import { playCheckSfx, playChipSfx, playWinSfx, isPokerSfxMuted, setPokerSfxMuted } from '../poker/pokerSfx';
import { useActivityFullscreen } from '../shared/useActivityFullscreen';
import { ChessPieceSvg } from './ChessPiecesSvg';
import '../shared/activities-shared.css';
import './ChessActivity.css';

type TimeControl = '3+0' | '5+0' | '10+0' | 'unlimited';
type ChessColor = 'w' | 'b';
type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

interface SeatInfo {
    userId: string;
    displayName: string;
    disconnected: boolean;
}

interface ChessState {
    roomId: string;
    fen: string;
    turn: ChessColor;
    phase: 'waiting' | 'playing' | 'ended';
    hostUserId: string | null;
    white: SeatInfo | null;
    black: SeatInfo | null;
    myColor: ChessColor | null;
    timeControl: TimeControl;
    whiteTimeMs: number;
    blackTimeMs: number;
    lastTickAt: number | null;
    inCheck: boolean;
    history: string[];
    lastMove: { from: string; to: string } | null;
    drawOfferBy: ChessColor | null;
    winner: ChessColor | 'draw' | null;
    resultText: string | null;
}

interface DragState {
    from: Square;
    color: ChessColor;
    type: PieceType;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    dragging: boolean;
    hoverSq: Square | null;
}

interface ChessActivityProps {
    socket: any;
    roomId: string;
    userId: string;
    displayName: string;
    speakingMap: Record<string, boolean>;
    onBackToHub?: () => void;
    onExit: () => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function formatClock(ms: number): string {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ChessActivity({
    socket,
    roomId,
    userId,
    displayName,
    speakingMap,
    onBackToHub,
    onExit,
}: ChessActivityProps) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const boardColRef = useRef<HTMLDivElement | null>(null);
    const boardRef = useRef<HTMLDivElement | null>(null);
    const { isFullscreen, toggleFullscreen } = useActivityFullscreen(rootRef);

    const [boardSize, setBoardSize] = useState(400);
    const [state, setState] = useState<ChessState | null>(null);
    const [selectedSq, setSelectedSq] = useState<Square | null>(null);
    const [drag, setDrag] = useState<DragState | null>(null);
    const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);
    const [clockNow, setClockNow] = useState(Date.now());
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [sfxMuted, setSfxMuted] = useState<boolean>(() => isPokerSfxMuted());

    const showErr = (m: string) => {
        setErrorMsg(m);
        setTimeout(() => setErrorMsg((c) => (c === m ? null : c)), 3000);
    };

    // Tahta boyutunu her pencereye sığacak şekilde otomatik ayarla (800x600 dahil)
    useEffect(() => {
        const el = boardColRef.current;
        if (!el) return;
        const measure = () => {
            const rect = el.getBoundingClientRect();
            const availW = Math.max(220, rect.width - 12);
            const availH = Math.max(220, rect.height - 104); // üst+alt oyuncu kartı payı
            setBoardSize(Math.floor(Math.min(availW, availH, isFullscreen ? 820 : 620)));
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [isFullscreen]);

    useEffect(() => {
        if (!socket) return;
        let prevLen = 0;
        let prevPhase = '';
        const handleState = (next: ChessState) => {
            if (next.history.length > prevLen) playCheckSfx();
            if (next.phase === 'ended' && prevPhase !== 'ended') playWinSfx();
            prevLen = next.history.length;
            prevPhase = next.phase;
            setState(next);
            setSelectedSq(null);
            setDrag(null);
            setPendingPromo(null);
        };
        socket.on('chess:state', handleState);
        socket.emit('chess:join', { roomId, userId, displayName }, (res: any) => {
            if (res?.snapshot) handleState(res.snapshot);
        });
        return () => {
            socket.off('chess:state', handleState);
            socket.emit('chess:leave-view');
        };
    }, [socket, roomId, userId, displayName]);

    useEffect(() => {
        if (state?.phase !== 'playing' || state.timeControl === 'unlimited') return;
        const id = window.setInterval(() => setClockNow(Date.now()), 250);
        return () => window.clearInterval(id);
    }, [state?.phase, state?.timeControl]);

    const chess = useMemo(() => {
        try {
            return new Chess(state?.fen || undefined);
        } catch {
            return new Chess();
        }
    }, [state?.fen]);

    const activeFromSq = drag?.from || selectedSq;
    const legalMoves = useMemo(() => {
        if (!activeFromSq || !state || state.phase !== 'playing') return [];
        try {
            return chess.moves({ square: activeFromSq, verbose: true });
        } catch {
            return [];
        }
    }, [chess, activeFromSq, state]);

    const emitCb = useCallback((event: string, data?: any) => {
        if (!socket) return;
        socket.emit(event, data, (res: any) => {
            if (res && res.ok === false && res.error) showErr(res.error);
        });
    }, [socket]);

    const isFlipped = state?.myColor === 'b';
    const isHost = Boolean(state && (!state.hostUserId || state.hostUserId === userId));
    const displayRanks = isFlipped ? [...RANKS].reverse() : RANKS;
    const displayFiles = isFlipped ? [...FILES].reverse() : FILES;

    const getSquareFromPoint = useCallback((clientX: number, clientY: number): Square | null => {
        const el = boardRef.current;
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
            return null;
        }
        const fIdx = Math.floor(((clientX - rect.left) / rect.width) * 8);
        const rIdx = Math.floor(((clientY - rect.top) / rect.height) * 8);
        if (fIdx < 0 || fIdx > 7 || rIdx < 0 || rIdx > 7) return null;
        return `${displayFiles[fIdx]}${displayRanks[rIdx]}` as Square;
    }, [displayFiles, displayRanks]);

    const tryMove = useCallback((from: Square, to: Square) => {
        if (!state || state.phase !== 'playing' || state.myColor !== state.turn) return false;
        const matching = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
        if (matching.length === 0) return false;
        if (matching.some((m) => m.promotion)) {
            setPendingPromo({ from, to });
        } else {
            playChipSfx();
            emitCb('chess:move', { from, to });
        }
        return true;
    }, [state, chess, emitCb]);

    // Global Pointer Drag-and-Drop
    useEffect(() => {
        if (!drag) return;
        const onMove = (e: PointerEvent) => {
            const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
            const hoverSq = getSquareFromPoint(e.clientX, e.clientY);
            setDrag((prev) => prev ? {
                ...prev,
                curX: e.clientX,
                curY: e.clientY,
                dragging: prev.dragging || dist > 5,
                hoverSq,
            } : null);
        };
        const onUp = (e: PointerEvent) => {
            const targetSq = getSquareFromPoint(e.clientX, e.clientY);
            const wasDragging = drag.dragging || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5;
            if (wasDragging && targetSq && targetSq !== drag.from) {
                tryMove(drag.from, targetSq);
                setSelectedSq(null);
            }
            setDrag(null);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    }, [drag, getSquareFromPoint, tryMove]);

    const handleSquarePointerDown = (e: React.PointerEvent, sq: Square) => {
        if (e.button !== 0 || !state || state.phase !== 'playing' || state.myColor !== state.turn) return;

        // Önceden seçili taş varsa ve hedef yasal hamleyse tıklayarak oyna
        if (selectedSq && selectedSq !== sq && tryMove(selectedSq, sq)) {
            setSelectedSq(null);
            return;
        }

        const piece = chess.get(sq);
        if (piece && piece.color === state.myColor) {
            e.preventDefault();
            setSelectedSq(sq);
            setDrag({
                from: sq,
                color: piece.color,
                type: piece.type as PieceType,
                startX: e.clientX,
                startY: e.clientY,
                curX: e.clientX,
                curY: e.clientY,
                dragging: false,
                hoverSq: sq,
            });
        } else {
            setSelectedSq(null);
        }
    };

    const elapsedSinceTick = state?.phase === 'playing' && state.lastTickAt ? Math.max(0, clockNow - state.lastTickAt) : 0;
    const whiteMs = state ? Math.max(0, state.whiteTimeMs - (state.turn === 'w' ? elapsedSinceTick : 0)) : 300000;
    const blackMs = state ? Math.max(0, state.blackTimeMs - (state.turn === 'b' ? elapsedSinceTick : 0)) : 300000;

    const renderPlayerCard = (color: ChessColor) => {
        const seat = color === 'w' ? state?.white : state?.black;
        const ms = color === 'w' ? whiteMs : blackMs;
        const isTurn = state?.phase === 'playing' && state.turn === color;
        const isSpeaking = Boolean(seat && (speakingMap[seat.userId] || speakingMap[seat.displayName]));

        return (
            <div className={`ch-player-card ${isTurn ? 'is-turn' : ''}`} style={{ width: boardSize }}>
                <div className="ch-p-left">
                    {seat ? (
                        <>
                            <div className={`ch-avatar-ring ${isSpeaking ? 'is-speaking' : ''}`}>
                                <Avatar name={seat.displayName} size="sm" />
                            </div>
                            <div className="ch-p-info">
                                <span className="ch-p-name">
                                    {seat.displayName} {state?.hostUserId === seat.userId ? '👑' : ''}
                                </span>
                                <span className="ch-p-role">{color === 'w' ? 'Beyaz' : 'Siyah'}</span>
                            </div>
                        </>
                    ) : (
                        <button
                            type="button"
                            className="ch-sit-btn"
                            disabled={state?.phase === 'playing'}
                            onClick={() => emitCb('chess:sit', { color })}
                        >
                            + {color === 'w' ? 'Beyaz Otur' : 'Siyah Otur'}
                        </button>
                    )}
                </div>
                {state?.timeControl !== 'unlimited' && (
                    <div className={`ch-clock ${isTurn ? 'running' : ''} ${ms < 30000 ? 'urgent' : ''}`}>
                        {formatClock(ms)}
                    </div>
                )}
            </div>
        );
    };

    const topColor: ChessColor = isFlipped ? 'w' : 'b';
    const bottomColor: ChessColor = isFlipped ? 'b' : 'w';

    return (
        <div className="ch-root" ref={rootRef}>
            <header className="ch-topbar">
                <div className="ch-top-left">
                    {onBackToHub && (
                        <button type="button" className="ch-pill-btn" onClick={onBackToHub}>
                            ← Oyunlar
                        </button>
                    )}
                    <span className="ch-badge">♞</span>
                    <span className="ch-title">Satranç</span>
                    {state?.phase === 'playing' && (
                        <span className="ch-meta">
                            Sıra: {state.turn === 'w' ? 'Beyaz' : 'Siyah'} {state.inCheck ? '· ŞAH!' : ''}
                        </span>
                    )}
                </div>
                <div className="ch-top-right">
                    {state?.phase === 'waiting' && (
                        <div className="ch-tc-group">
                            {(['3+0', '5+0', '10+0', 'unlimited'] as TimeControl[]).map((tc) => (
                                <button
                                    key={tc}
                                    type="button"
                                    disabled={!isHost}
                                    className={`ch-tc-btn ${state.timeControl === tc ? 'active' : ''}`}
                                    onClick={() => emitCb('chess:time-control', { timeControl: tc })}
                                >
                                    {tc === 'unlimited' ? 'Süresiz' : tc}
                                </button>
                            ))}
                        </div>
                    )}
                    <button
                        type="button"
                        className="ch-icon-btn"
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
                    <button type="button" className="ch-exit-btn" onClick={onExit}>
                        Aktiviteden Çık
                    </button>
                </div>
            </header>

            {errorMsg && <div className="ch-toast">⚠️ {errorMsg}</div>}

            <main className="ch-layout">
                <div className="ch-board-col" ref={boardColRef}>
                    {renderPlayerCard(topColor)}

                    <div className="ch-board-wrap" style={{ width: boardSize, height: boardSize }}>
                        <div className="ch-board" ref={boardRef}>
                            {displayRanks.map((rank, rIdx) =>
                                displayFiles.map((file, fIdx) => {
                                    const sq = `${file}${rank}` as Square;
                                    const piece = chess.get(sq);
                                    const isLight = (rIdx + fIdx) % 2 === 0;
                                    const isSelected = activeFromSq === sq;
                                    const isLast = state?.lastMove && (state.lastMove.from === sq || state.lastMove.to === sq);
                                    const moveHint = legalMoves.find((m) => m.to === sq);
                                    const isHovered = drag?.dragging && drag.hoverSq === sq;
                                    const isDraggedOrigin = drag?.dragging && drag.from === sq;
                                    const isKingCheck =
                                        state?.inCheck && piece?.type === 'k' && piece.color === state.turn;

                                    return (
                                        <div
                                            key={sq}
                                            className={`ch-sq ${isLight ? 'light' : 'dark'} ${isSelected ? 'selected' : ''} ${isLast ? 'last-move' : ''} ${isHovered ? 'drag-hover' : ''} ${isKingCheck ? 'in-check' : ''}`}
                                            onPointerDown={(e) => handleSquarePointerDown(e, sq)}
                                        >
                                            {piece && !isDraggedOrigin && (
                                                <ChessPieceSvg
                                                    color={piece.color}
                                                    type={piece.type as PieceType}
                                                />
                                            )}
                                            {moveHint && (
                                                <span className={piece ? 'ch-capture-ring' : 'ch-move-dot'} />
                                            )}
                                            {fIdx === 0 && <span className={`ch-coord rank ${isLight ? 'on-light' : 'on-dark'}`}>{rank}</span>}
                                            {rIdx === 7 && <span className={`ch-coord file ${isLight ? 'on-light' : 'on-dark'}`}>{file}</span>}
                                        </div>
                                    );
                                }),
                            )}
                        </div>

                        {pendingPromo && (
                            <div className="ch-promo-overlay">
                                <div className="ch-promo-box">
                                    <span>Terfi Taşı Seç:</span>
                                    <div className="ch-promo-row">
                                        {(['q', 'r', 'b', 'n'] as const).map((p) => (
                                            <button
                                                key={p}
                                                type="button"
                                                onClick={() => {
                                                    emitCb('chess:move', { from: pendingPromo.from, to: pendingPromo.to, promotion: p });
                                                    setPendingPromo(null);
                                                }}
                                            >
                                                <ChessPieceSvg color={state?.myColor || 'w'} type={p} />
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {renderPlayerCard(bottomColor)}
                </div>

                {/* Sağ Yan Panel */}
                <aside className="ch-side">
                    {state?.phase === 'waiting' && (
                        <div className="ch-side-card">
                            {isHost ? (
                                <>
                                    <button
                                        type="button"
                                        className="ch-btn primary"
                                        disabled={!state.white || !state.black}
                                        onClick={() => emitCb('chess:start')}
                                    >
                                        👑 Oyunu Başlat
                                    </button>
                                    <button type="button" className="ch-btn" onClick={() => emitCb('chess:swap')}>
                                        ⇄ Tarafları Değiştir
                                    </button>
                                </>
                            ) : (
                                <div className="ch-hint">Oda sahibinin oyunu başlatması bekleniyor...</div>
                            )}
                            {state.myColor && (
                                <button type="button" className="ch-btn" onClick={() => emitCb('chess:stand')}>
                                    Ayağa Kalk
                                </button>
                            )}
                        </div>
                    )}

                    {state?.phase === 'ended' && (
                        <div className="ch-side-card result">
                            <strong>{state.resultText}</strong>
                            {isHost && (
                                <button type="button" className="ch-btn primary" onClick={() => emitCb('chess:reset')}>
                                    🔄 Yeni Oyun
                                </button>
                            )}
                        </div>
                    )}

                    {state?.phase === 'playing' && state.myColor && (
                        <div className="ch-side-card">
                            {state.drawOfferBy && state.drawOfferBy !== state.myColor ? (
                                <>
                                    <div className="ch-hint">Rakip beraberlik teklif etti!</div>
                                    <div className="ch-btn-pair">
                                        <button type="button" className="ch-btn primary" onClick={() => emitCb('chess:respond-draw', { accept: true })}>
                                            Kabul
                                        </button>
                                        <button type="button" className="ch-btn danger" onClick={() => emitCb('chess:respond-draw', { accept: false })}>
                                            Reddet
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <button type="button" className="ch-btn" onClick={() => emitCb('chess:offer-draw')}>
                                    ½ Beraberlik Teklif Et
                                </button>
                            )}
                            <button type="button" className="ch-btn danger" onClick={() => emitCb('chess:resign')}>
                                🏳 Terk Et
                            </button>
                        </div>
                    )}

                    <div className="ch-moves-card">
                        <div className="ch-moves-title">Hamleler ({state?.history.length || 0})</div>
                        <div className="ch-moves-list">
                            {Array.from({ length: Math.ceil((state?.history.length || 0) / 2) }).map((_, i) => (
                                <div key={i} className="ch-move-row">
                                    <span className="ch-m-num">{i + 1}.</span>
                                    <span>{state?.history[i * 2]}</span>
                                    <span>{state?.history[i * 2 + 1] || ''}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </aside>
            </main>

            {/* Sürüklenen taş hayaleti */}
            {drag?.dragging && (
                <div
                    className="ch-drag-ghost"
                    style={{
                        left: drag.curX,
                        top: drag.curY,
                        width: Math.max(36, Math.round(boardSize / 8)),
                        height: Math.max(36, Math.round(boardSize / 8)),
                    }}
                >
                    <ChessPieceSvg color={drag.color} type={drag.type} />
                </div>
            )}
        </div>
    );
}
