import { PokerSettings, SeatPublicState } from './types';

interface SettingsPopoverProps {
    isOpen: boolean;
    isHost: boolean;
    settings: PokerSettings;
    mySeat: SeatPublicState | null;
    botCount: number;
    emptySeatCount: number;
    fourColorDeck: boolean;
    onToggleFourColorDeck: () => void;
    onUpdateSettings: (patch: Partial<PokerSettings>) => void;
    onAddBot: () => void;
    onRemoveBot: () => void;
    onRebuy: () => void;
    onClose: () => void;
}

const BLIND_PRESETS = [
    { sb: 25, bb: 50, label: '25 / 50' },
    { sb: 50, bb: 100, label: '50 / 100' },
    { sb: 100, bb: 200, label: '100 / 200' },
    { sb: 250, bb: 500, label: '250 / 500' },
];

const CHIP_PRESETS = [5000, 10000, 25000, 50000];
const TURN_PRESETS = [15, 20, 30];

export function SettingsPopover({
    isOpen,
    isHost,
    settings,
    mySeat,
    botCount,
    emptySeatCount,
    fourColorDeck,
    onToggleFourColorDeck,
    onUpdateSettings,
    onAddBot,
    onRemoveBot,
    onRebuy,
    onClose,
}: SettingsPopoverProps) {
    if (!isOpen) return null;

    return (
        <div className="pk-settings-popover" role="dialog" aria-label="Masa Ayarları">
            <div className="pk-settings-header">
                <span>Masa Ayarları</span>
                <button type="button" className="pk-settings-close" onClick={onClose}>✕</button>
            </div>

            {/* Yerel Görünüm Ayarı */}
            <div className="pk-setting-group">
                <label className="pk-setting-toggle">
                    <span>4-Renkli Deste (Karo Mavi, Sinek Yeşil)</span>
                    <input
                        type="checkbox"
                        checked={fourColorDeck}
                        onChange={onToggleFourColorDeck}
                    />
                </label>
            </div>

            {/* Rebuy */}
            {mySeat && mySeat.chips < settings.startingChips && (
                <div className="pk-setting-group">
                    <button type="button" className="pk-setting-action-btn" onClick={onRebuy}>
                        ♻️ Çip Yenile / Rebuy ({settings.startingChips.toLocaleString('en-US')})
                    </button>
                </div>
            )}

            <div className="pk-setting-divider" />

            {/* Masa Sahibi Ayarları */}
            {!isHost && (
                <div className="pk-setting-note">
                    Masa kuralları ve bot ayarları yalnızca masa sahibine açıktır.
                </div>
            )}

            <div className={`pk-setting-group ${!isHost ? 'is-disabled' : ''}`}>
                <span className="pk-setting-label">Başlangıç Çipi</span>
                <div className="pk-chip-grid">
                    {CHIP_PRESETS.map((amount) => (
                        <button
                            key={amount}
                            type="button"
                            disabled={!isHost}
                            className={`pk-option-pill ${settings.startingChips === amount ? 'active' : ''}`}
                            onClick={() => onUpdateSettings({ startingChips: amount })}
                        >
                            {amount.toLocaleString('en-US')}
                        </button>
                    ))}
                </div>
            </div>

            <div className={`pk-setting-group ${!isHost ? 'is-disabled' : ''}`}>
                <span className="pk-setting-label">Blind Kademesi (SB / BB)</span>
                <div className="pk-chip-grid">
                    {BLIND_PRESETS.map((b) => (
                        <button
                            key={b.label}
                            type="button"
                            disabled={!isHost}
                            className={`pk-option-pill ${settings.smallBlind === b.sb && settings.bigBlind === b.bb ? 'active' : ''}`}
                            onClick={() => onUpdateSettings({ smallBlind: b.sb, bigBlind: b.bb })}
                        >
                            {b.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className={`pk-setting-group ${!isHost ? 'is-disabled' : ''}`}>
                <span className="pk-setting-label">Hamle Süresi</span>
                <div className="pk-chip-grid cols-3">
                    {TURN_PRESETS.map((sec) => (
                        <button
                            key={sec}
                            type="button"
                            disabled={!isHost}
                            className={`pk-option-pill ${settings.turnSeconds === sec ? 'active' : ''}`}
                            onClick={() => onUpdateSettings({ turnSeconds: sec })}
                        >
                            {sec} sn
                        </button>
                    ))}
                </div>
            </div>

            <div className={`pk-setting-group ${!isHost ? 'is-disabled' : ''}`}>
                <span className="pk-setting-label">Bot Yönetimi ({botCount} Bot)</span>
                <div className="pk-bot-row">
                    <button
                        type="button"
                        disabled={!isHost || emptySeatCount === 0}
                        className="pk-setting-action-btn primary"
                        onClick={onAddBot}
                    >
                        + Bot Ekle
                    </button>
                    <button
                        type="button"
                        disabled={!isHost || botCount === 0}
                        className="pk-setting-action-btn danger"
                        onClick={onRemoveBot}
                    >
                        − Bot Kaldır
                    </button>
                </div>
            </div>
        </div>
    );
}
