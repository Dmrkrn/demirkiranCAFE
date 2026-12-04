/**
 * Device & Audio Settings Persistence Helper
 * ==========================================
 * Saves both deviceId and device label so Chromium USB re-enumeration
 * (e.g. HyperX wireless dongles) still resolves the user's chosen device.
 */

export type DeviceKind = 'mic' | 'speaker' | 'camera';

const ID_KEYS: Record<DeviceKind, string> = {
    mic: 'demirkiran-active-mic',
    speaker: 'demirkiran-active-speaker',
    camera: 'demirkiran-active-camera',
};

const LABEL_KEYS: Record<DeviceKind, string> = {
    mic: 'demirkiran-active-mic-label',
    speaker: 'demirkiran-active-speaker-label',
    camera: 'demirkiran-active-camera-label',
};

const stripPrefix = (label: string) =>
    label.replace(/^(Default|Varsayılan|Communications|İletişim)\s*-\s*/i, '').trim();

export function savePreferredDevice(kind: DeviceKind, deviceId: string, label?: string): void {
    try {
        localStorage.setItem(ID_KEYS[kind], deviceId);
        if (label !== undefined) {
            localStorage.setItem(LABEL_KEYS[kind], label);
        }
    } catch (e) {
        console.warn('Cihaz tercihi kaydedilemedi:', e);
    }
}

export function resolvePreferredDeviceId(
    devices: Array<{ deviceId: string; label: string }>,
    kind: DeviceKind
): string {
    if (devices.length === 0) return '';

    const savedId = localStorage.getItem(ID_KEYS[kind]) || '';
    const savedLabel = localStorage.getItem(LABEL_KEYS[kind]) || '';

    // 1. Exact deviceId match
    if (savedId) {
        const idMatch = devices.find((d) => d.deviceId === savedId);
        if (idMatch) {
            if (idMatch.label && idMatch.label !== savedLabel) {
                savePreferredDevice(kind, idMatch.deviceId, idMatch.label);
            }
            return idMatch.deviceId;
        }
    }

    // 2. Fallback to label match (handles USB re-enumeration on Windows)
    if (savedLabel) {
        const nonDefaultDevices = devices.filter(
            (d) => d.deviceId !== 'default' && d.deviceId !== 'communications'
        );
        const exactLabel =
            nonDefaultDevices.find((d) => d.label === savedLabel) ||
            devices.find((d) => d.label === savedLabel);

        if (exactLabel) {
            savePreferredDevice(kind, exactLabel.deviceId, exactLabel.label);
            return exactLabel.deviceId;
        }

        const strippedSaved = stripPrefix(savedLabel);
        if (strippedSaved) {
            const strippedMatch =
                nonDefaultDevices.find((d) => stripPrefix(d.label) === strippedSaved) ||
                devices.find((d) => stripPrefix(d.label) === strippedSaved);

            if (strippedMatch) {
                savePreferredDevice(kind, strippedMatch.deviceId, strippedMatch.label);
                return strippedMatch.deviceId;
            }
        }
    }

    // 3. No saved match -> return first available without overwriting saved label if unplugged
    return devices[0]?.deviceId || '';
}

export function getStoredNumber(key: string, fallback: number): number {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : fallback;
    } catch {
        return fallback;
    }
}

export function setStoredNumber(key: string, value: number): void {
    try {
        localStorage.setItem(key, String(value));
    } catch (e) {
        console.warn('Ayar kaydedilemedi:', e);
    }
}

async function openPreferredStream(
    kind: 'mic' | 'camera',
    preferredDeviceId?: string
): Promise<MediaStream> {
    const mediaKind = kind === 'mic' ? 'audioinput' : 'videoinput';
    const baseConstraints: MediaTrackConstraints =
        kind === 'mic'
            ? {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            }
            : {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 },
            };

    const makeConstraints = (deviceId?: string): MediaStreamConstraints =>
        kind === 'mic'
            ? {
                audio: deviceId ? { ...baseConstraints, deviceId: { exact: deviceId } } : baseConstraints,
                video: false,
            }
            : {
                audio: false,
                video: deviceId ? { ...baseConstraints, deviceId: { exact: deviceId } } : baseConstraints,
            };

    const persistOpened = (stream: MediaStream, fallbackId?: string) => {
        const track = kind === 'mic' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
        if (track) {
            const actualId = track.getSettings?.().deviceId || fallbackId || '';
            if (actualId) {
                savePreferredDevice(kind, actualId, track.label || undefined);
            }
        }
        return stream;
    };

    const targetId =
        preferredDeviceId !== undefined
            ? preferredDeviceId
            : (localStorage.getItem(ID_KEYS[kind]) || '');
    const savedLabel = localStorage.getItem(LABEL_KEYS[kind]) || '';

    // 1. Exact ID attempt when a specific hardware device was chosen
    if (targetId && targetId !== 'default' && targetId !== 'communications') {
        try {
            const stream = await navigator.mediaDevices.getUserMedia(makeConstraints(targetId));
            return persistOpened(stream, targetId);
        } catch (err) {
            console.warn(`⚠️ ${kind} exact deviceId açılamadı (${targetId}), etiket eşleştirmesi deneniyor:`, err);
        }
    }

    // 2. Enumerate devices and resolve by saved label (handles USB dongle re-enumeration)
    if (savedLabel || (targetId && targetId !== 'default' && targetId !== 'communications')) {
        try {
            let devs = await navigator.mediaDevices.enumerateDevices();
            let matching = devs
                .filter((d) => d.kind === mediaKind)
                .map((d) => ({ deviceId: d.deviceId, label: d.label || '' }));

            if (matching.length > 0 && matching.every((d) => !d.label)) {
                try {
                    const permStream = await navigator.mediaDevices.getUserMedia(
                        kind === 'mic' ? { audio: true } : { video: true }
                    );
                    permStream.getTracks().forEach((t) => t.stop());
                    devs = await navigator.mediaDevices.enumerateDevices();
                    matching = devs
                        .filter((d) => d.kind === mediaKind)
                        .map((d) => ({ deviceId: d.deviceId, label: d.label || '' }));
                } catch { }
            }

            const resolvedId = resolvePreferredDeviceId(matching, kind);
            if (
                resolvedId &&
                resolvedId !== 'default' &&
                resolvedId !== 'communications' &&
                resolvedId !== targetId
            ) {
                try {
                    const stream = await navigator.mediaDevices.getUserMedia(makeConstraints(resolvedId));
                    return persistOpened(stream, resolvedId);
                } catch (err) {
                    console.warn(`⚠️ ${kind} resolved deviceId açılamadı (${resolvedId}):`, err);
                }
            }
        } catch { }
    }

    // 3. Explicit default/communications exact attempt before final fallback
    if (targetId === 'default' || targetId === 'communications') {
        try {
            const stream = await navigator.mediaDevices.getUserMedia(makeConstraints(targetId));
            return persistOpened(stream, targetId);
        } catch { }
    }

    // 4. Final fallback to system default without overwriting saved preference label
    return navigator.mediaDevices.getUserMedia(makeConstraints());
}

export function openPreferredAudioStream(preferredDeviceId?: string): Promise<MediaStream> {
    return openPreferredStream('mic', preferredDeviceId);
}

export function openPreferredVideoStream(preferredDeviceId?: string): Promise<MediaStream> {
    return openPreferredStream('camera', preferredDeviceId);
}
