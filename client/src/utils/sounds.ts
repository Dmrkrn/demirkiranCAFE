/**
 * Modern Airy WebAudio Sound Engine
 * ==================================
 * Shared AudioContext with automatic unlock + awaited resume before scheduling notes.
 */

import { getStoredNumber, setStoredNumber } from './deviceStorage';

const SPEAKER_VOLUME_KEY = 'demirkiran-speaker-volume';
const CHAT_VOLUME_KEY = 'demirkiran-chat-volume';

let sharedAudioCtx: AudioContext | null = null;
let preferredSinkId = '';

function getAudioContext(): AudioContext | null {
    try {
        if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
            const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            sharedAudioCtx = new Ctx();
            if (preferredSinkId && preferredSinkId !== 'default' && (sharedAudioCtx as any).setSinkId) {
                (sharedAudioCtx as any).setSinkId(preferredSinkId).catch(() => {});
            }
        }
        return sharedAudioCtx;
    } catch (e) {
        console.warn('AudioContext oluşturulamadı:', e);
        return null;
    }
}

// Unlock AudioContext on first user gesture (so WebSocket-triggered sounds play reliably)
if (typeof window !== 'undefined') {
    const unlockAudio = () => {
        const ctx = getAudioContext();
        if (ctx && ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
}

function withRunningContext(cb: (ctx: AudioContext) => void): void {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
        ctx.resume()
            .then(() => {
                if (ctx.state === 'running') {
                    cb(ctx);
                }
            })
            .catch(() => {});
        return;
    }

    cb(ctx);
}

export function setSoundOutputDevice(sinkId: string): void {
    preferredSinkId = sinkId || '';
    if (sharedAudioCtx && sharedAudioCtx.state !== 'closed' && (sharedAudioCtx as any).setSinkId) {
        const targetSink = !sinkId || sinkId === 'default' ? '' : sinkId;
        (sharedAudioCtx as any).setSinkId(targetSink).catch(() => {});
    }
}

export function getChatVolume(): number {
    return Math.max(0, Math.min(100, getStoredNumber(CHAT_VOLUME_KEY, 70)));
}

export function setChatVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    setStoredNumber(CHAT_VOLUME_KEY, clamped);
}

function getMasterSpeakerScale(): number {
    return Math.max(0, Math.min(1, getStoredNumber(SPEAKER_VOLUME_KEY, 100) / 100));
}

interface NoteOptions {
    freq: number;
    endFreq?: number;
    delay?: number;
    duration?: number;
    gain?: number;
    type?: OscillatorType;
}

function playNote(ctx: AudioContext, {
    freq,
    endFreq,
    delay = 0,
    duration = 0.08,
    gain = 0.16,
    type = 'sine',
}: NoteOptions): void {
    if (gain <= 0.0005) return;

    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const hp = ctx.createBiquadFilter();
    const lp = ctx.createBiquadFilter();
    const gainNode = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
    }

    hp.type = 'highpass';
    hp.frequency.setValueAtTime(300, t0);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t0);

    gainNode.gain.setValueAtTime(0.0001, t0);
    gainNode.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(hp);
    hp.connect(lp);
    lp.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
}

/** Crisp send-pop for own chat messages & bright 2-note chime for incoming messages */
export const playChatSound = (isSelf = false): void => {
    const chatVol = getChatVolume() / 100;
    const speakerVol = getMasterSpeakerScale();
    const scale = chatVol * speakerVol;
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        if (isSelf) {
            playNote(ctx, { freq: 659.25, delay: 0, duration: 0.07, gain: 0.18 * scale, type: 'sine' });
            playNote(ctx, { freq: 880.00, delay: 0.045, duration: 0.085, gain: 0.16 * scale, type: 'sine' });
        } else {
            playNote(ctx, { freq: 783.99, delay: 0, duration: 0.09, gain: 0.28 * scale, type: 'triangle' });
            playNote(ctx, { freq: 1174.66, delay: 0.065, duration: 0.13, gain: 0.28 * scale, type: 'sine' });
        }
    });
};

/** Soft tactile descending micro-chime */
export const playMuteSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 659.25, delay: 0, duration: 0.07, gain: 0.17 * scale });
        playNote(ctx, { freq: 493.88, delay: 0.055, duration: 0.08, gain: 0.15 * scale });
    });
};

/** Soft tactile ascending micro-chime */
export const playUnmuteSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 493.88, delay: 0, duration: 0.07, gain: 0.16 * scale });
        playNote(ctx, { freq: 739.99, delay: 0.055, duration: 0.08, gain: 0.18 * scale });
    });
};

/** Gentle descending fifth */
export const playDeafenSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 587.33, delay: 0, duration: 0.09, gain: 0.18 * scale });
        playNote(ctx, { freq: 392.00, delay: 0.07, duration: 0.10, gain: 0.16 * scale });
    });
};

/** Gentle ascending fifth */
export const playUndeafenSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 392.00, delay: 0, duration: 0.09, gain: 0.16 * scale });
        playNote(ctx, { freq: 587.33, delay: 0.07, duration: 0.10, gain: 0.19 * scale });
    });
};

/** Airy welcoming chord arpeggio */
export const playJoinSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 587.33, delay: 0, duration: 0.095, gain: 0.16 * scale });
        playNote(ctx, { freq: 880.00, delay: 0.065, duration: 0.11, gain: 0.16 * scale });
        playNote(ctx, { freq: 1174.66, delay: 0.12, duration: 0.14, gain: 0.13 * scale });
    });
};

/** Soft airy departure */
export const playLeaveSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 739.99, delay: 0, duration: 0.09, gain: 0.16 * scale });
        playNote(ctx, { freq: 554.37, delay: 0.07, duration: 0.11, gain: 0.14 * scale });
    });
};

/** Unmistakable 3-note descending "you dropped from the room" alert */
export const playDisconnectSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 880.00, delay: 0, duration: 0.13, gain: 0.30 * scale, type: 'triangle' });
        playNote(ctx, { freq: 659.25, delay: 0.11, duration: 0.13, gain: 0.28 * scale, type: 'triangle' });
        playNote(ctx, { freq: 440.00, delay: 0.22, duration: 0.20, gain: 0.30 * scale, type: 'triangle' });
    });
};

/** Clear 3-note ascending "back in room" chime */
export const playReconnectSound = (): void => {
    const scale = getMasterSpeakerScale();
    if (scale <= 0) return;

    withRunningContext((ctx) => {
        playNote(ctx, { freq: 440.00, delay: 0, duration: 0.10, gain: 0.20 * scale });
        playNote(ctx, { freq: 659.25, delay: 0.085, duration: 0.11, gain: 0.22 * scale });
        playNote(ctx, { freq: 880.00, delay: 0.17, duration: 0.14, gain: 0.22 * scale });
    });
};
