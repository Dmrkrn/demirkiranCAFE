/**
 * Hafif, sıfır-bağımlılıklı Web Audio API poker ses efektleri.
 * Kapatma tercihi localStorage'da saklanır.
 */
const STORAGE_KEY = 'demirkiran-poker-sfx-muted';

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!sharedCtx) {
        sharedCtx = new AudioContextClass();
    }
    if (sharedCtx.state === 'suspended') {
        sharedCtx.resume().catch(() => { });
    }
    return sharedCtx;
}

export function isPokerSfxMuted(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

export function setPokerSfxMuted(muted: boolean): void {
    try {
        localStorage.setItem(STORAGE_KEY, muted ? 'true' : 'false');
    } catch { }
}

function playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainLevel = 0.08,
    endFreq?: number,
    delaySec = 0,
): void {
    if (isPokerSfxMuted()) return;
    const ctx = getCtx();
    if (!ctx) return;

    try {
        const now = ctx.currentTime + delaySec;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (endFreq !== undefined) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(gainLevel, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + durationSec + 0.02);
    } catch { }
}

function playNoiseBurst(durationSec: number, filterFreq: number, gainLevel = 0.05, delaySec = 0): void {
    if (isPokerSfxMuted()) return;
    const ctx = getCtx();
    if (!ctx) return;

    try {
        const sampleCount = Math.floor(ctx.sampleRate * durationSec);
        const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < sampleCount; i++) {
            data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
        }

        const src = ctx.createBufferSource();
        src.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = filterFreq;
        filter.Q.value = 1.6;

        const gain = ctx.createGain();
        const now = ctx.currentTime + delaySec;
        gain.gain.setValueAtTime(gainLevel, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
    } catch { }
}

export function playDealSfx(): void {
    playNoiseBurst(0.07, 1900, 0.045, 0);
    playNoiseBurst(0.07, 2200, 0.04, 0.08);
}

export function playFlipSfx(): void {
    playNoiseBurst(0.09, 2600, 0.055, 0);
    playTone(340, 0.08, 'triangle', 0.035, 520);
}

export function playCheckSfx(): void {
    playTone(220, 0.055, 'triangle', 0.075, 160, 0);
    playTone(240, 0.055, 'triangle', 0.06, 170, 0.085);
}

export function playChipSfx(): void {
    playTone(1850, 0.05, 'sine', 0.04, 1400, 0);
    playTone(2400, 0.06, 'sine', 0.035, 1900, 0.03);
    playTone(3100, 0.05, 'sine', 0.025, 2500, 0.06);
}

export function playFoldSfx(): void {
    playNoiseBurst(0.11, 900, 0.045, 0);
    playTone(180, 0.09, 'sine', 0.03, 95);
}

export function playTurnWarnSfx(): void {
    playTone(680, 0.08, 'sine', 0.045, 620, 0);
}

export function playWinSfx(): void {
    playTone(523.25, 0.14, 'triangle', 0.065, undefined, 0);
    playTone(659.25, 0.14, 'triangle', 0.065, undefined, 0.09);
    playTone(783.99, 0.22, 'triangle', 0.075, undefined, 0.18);
    playTone(1046.5, 0.34, 'sine', 0.06, undefined, 0.27);
}
