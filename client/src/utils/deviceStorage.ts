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
