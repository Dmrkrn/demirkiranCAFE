/**
 * QualitySelector Bileşeni
 * =========================
 * 
 * Video kalitesi seçici dropdown.
 */

import { QualityPreset, QUALITY_PRESETS } from '../hooks/useQualitySettings';
import './QualitySelector.css';

interface QualitySelectorProps {
    currentQuality: QualityPreset;
    onQualityChange: (quality: QualityPreset) => void;
}

const qualityLabels: Record<QualityPreset, string> = {
    hd60: '720p 60fps',
    fhd60: '1080p 60fps',
};

export function QualitySelector({ currentQuality, onQualityChange }: QualitySelectorProps) {
    const preset = QUALITY_PRESETS[currentQuality];
    return (
        <div
            className="quality-selector"
            title={`Yayın Kalitesi: ${preset.width}x${preset.height} @ ${preset.frameRate}fps`}
        >
            <span className="quality-dot" aria-hidden="true" />
            <select
                value={currentQuality}
                onChange={(e) => onQualityChange(e.target.value as QualityPreset)}
                aria-label="Yayın Kalitesi"
            >
                {Object.entries(qualityLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                        {label}
                    </option>
                ))}
            </select>
        </div>
    );
}
