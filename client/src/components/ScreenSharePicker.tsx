/**
 * ScreenSharePicker Bileşeni
 * ==========================
 * 
 * Ekran paylaşımı için kaynak seçim modal'ı.
 * Discord'daki "Hangi ekranı paylaşmak istersin?" ekranı gibi.
 */

import { useEffect, useState } from 'react';
import { MonitorIcon, CloseIcon, CheckIcon } from './Icons';
import './ScreenSharePicker.css';

interface DesktopSource {
    id: string;
    name: string;
    thumbnail: string;
}

interface ScreenSharePickerProps {
    sources: DesktopSource[];
    onSelect: (sourceId: string, includeAudio: boolean) => void;
    onCancel: () => void;
}

export function ScreenSharePicker({ sources, onSelect, onCancel }: ScreenSharePickerProps) {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [filter, setFilter] = useState<'all' | 'screen' | 'window'>('all');
    const [includeAudio, setIncludeAudio] = useState(true);

    // Escape tuşu ile kapat
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onCancel();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onCancel]);

    // Kaynakları filtrele
    const filteredSources = sources.filter(source => {
        if (filter === 'all') return true;
        if (filter === 'screen') return source.name.toLowerCase().includes('screen') || source.name.toLowerCase().includes('ekran');
        if (filter === 'window') return !source.name.toLowerCase().includes('screen') && !source.name.toLowerCase().includes('ekran');
        return true;
    });

    const handleShare = () => {
        if (selectedId) {
            onSelect(selectedId, includeAudio);
        }
    };

    return (
        <div className="screen-picker-overlay" onClick={onCancel}>
            <div className="screen-picker-modal" onClick={e => e.stopPropagation()}>
                <div className="screen-picker-header">
                    <div className="screen-picker-title-row">
                        <div className="screen-picker-icon">
                            <MonitorIcon size={18} />
                        </div>
                        <div>
                            <h2>Ekran Paylaş</h2>
                            <p>Paylaşmak istediğin ekranı veya pencereyi seç</p>
                        </div>
                    </div>
                    <button type="button" className="screen-picker-close" onClick={onCancel} title="Kapat">
                        <CloseIcon size={16} />
                    </button>
                </div>

                <div className="screen-picker-filters">
                    <div className="filter-segmented">
                        <button
                            type="button"
                            className={`filter-button ${filter === 'all' ? 'active' : ''}`}
                            onClick={() => setFilter('all')}
                        >
                            Tümü
                        </button>
                        <button
                            type="button"
                            className={`filter-button ${filter === 'screen' ? 'active' : ''}`}
                            onClick={() => setFilter('screen')}
                        >
                            Ekranlar
                        </button>
                        <button
                            type="button"
                            className={`filter-button ${filter === 'window' ? 'active' : ''}`}
                            onClick={() => setFilter('window')}
                        >
                            Pencereler
                        </button>
                    </div>
                </div>

                <div className="screen-picker-grid">
                    {filteredSources.length === 0 ? (
                        <div className="no-sources">
                            <MonitorIcon size={32} />
                            <p>Paylaşılabilir kaynak bulunamadı</p>
                        </div>
                    ) : (
                        filteredSources.map(source => (
                            <div
                                key={source.id}
                                className={`source-item ${selectedId === source.id ? 'selected' : ''}`}
                                onClick={() => setSelectedId(source.id)}
                            >
                                <div className="source-thumbnail">
                                    <img src={source.thumbnail} alt={source.name} />
                                    {selectedId === source.id && (
                                        <span className="source-check-badge">
                                            <CheckIcon size={12} />
                                        </span>
                                    )}
                                </div>
                                <div className="source-name" title={source.name}>
                                    {source.name}
                                </div>
                            </div>
                        ))
                    )}
                </div>

                <div className="screen-picker-footer">
                    <label className="audio-share-toggle">
                        <input
                            type="checkbox"
                            checked={includeAudio}
                            onChange={(e) => setIncludeAudio(e.target.checked)}
                        />
                        <span className="audio-toggle-track" aria-hidden="true">
                            <span className="audio-toggle-thumb" />
                        </span>
                        <span className="audio-toggle-copy">
                            <strong>Sistem Sesini Paylaş</strong>
                            <small>Uygulama içi sesler hariç tutulur</small>
                        </span>
                    </label>
                    <div className="screen-picker-actions">
                        <button type="button" className="cancel-button" onClick={onCancel}>
                            İptal
                        </button>
                        <button
                            type="button"
                            className="share-button"
                            onClick={handleShare}
                            disabled={!selectedId}
                        >
                            Yayını Başlat
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
