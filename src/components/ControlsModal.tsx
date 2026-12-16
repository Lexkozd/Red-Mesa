import React from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';

interface ControlsModalProps {
  open: boolean;
  muted: boolean;
  volume: number;
  onClose: () => void;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
  onReturnToTitle?: () => void;
}

const CONTROL_GROUPS = [
  {
    heading: 'Horseback Riding & Gaits',
    items: [
      ['W / S', 'Step up or down across 5 gaits (Halt · Walk · Trot · Canter · Gallop)'],
      ['A / D', 'Inertia-weighted steering with natural turning radius'],
      ['Tap Shift', 'Rhythmic spur synced to hoofbeats for burst Gallop & stamina conservation'],
      ['Space', 'Rein brake · Rear-Up (Bond Lv.2 halted) · Skid-Stop (Bond Lv.3 gallop)'],
      ['E', 'Mount or dismount Cinder'],
    ],
  },
  {
    heading: 'Horse Care & Bonding',
    items: [
      ['H', 'Whistle to summon Cinder across the frontier'],
      ['B', 'Brush Cinder’s coat (+Calmness, +Stamina Core, +Bond XP)'],
      ['F', 'Feed Cinder oats (+Stamina, +Stamina Core, +Bond XP)'],
      ['G', 'Calm & soothe Cinder (+Calmness, +Bond XP)'],
    ],
  },
  {
    heading: 'Revolver Gunplay, Dead Eye & Duels',
    items: [
      ['Left-Click', 'Fire Schofield revolver anytime (hip-fire or aimed) · Paint/fire in Dead Eye'],
      ['Right-Click (Hold) / Q', 'Zoom into over-the-shoulder aiming'],
      ['X / Tab', 'Toggle Dead Eye (0.22× slow motion) · Sweep or click up to 6 targets'],
      ['R', 'Reload 6-round revolver cylinder'],
      ['Space (Duel)', 'Build focus tension before the High-Noon draw bell'],
    ],
  },
  {
    heading: 'Camera, Frontier Map & World',
    items: [
      ['Mouse Move / Arrows', 'Aim crosshair and orbit camera smoothly around Silas & Cinder'],
      ['C', 'Toggle sweeping Cinema Mode camera'],
      ['M', 'Open parchment Frontier Map & Silas’s Journal'],
      ['Space / Esc (Cutscene)', 'Advance narrative line or skip widescreen cutscene'],
    ],
  },
];

export const ControlsModal: React.FC<ControlsModalProps> = ({
  open,
  muted,
  volume,
  onClose,
  onToggleMute,
  onVolumeChange,
  onReturnToTitle,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14110F]/88 p-6 pointer-events-auto">
      <div className="hud-panel-solid w-full max-w-4xl max-h-[88vh] flex flex-col border border-[#F3ECE2]/18">
        {/* Header */}
        <div className="flex items-center justify-between px-7 py-5 border-b border-[#F3ECE2]/14">
          <div>
            <div className="font-mono-metrics text-[11px] tracking-[0.24em] uppercase text-[#D4A359]">
              Field Reference
            </div>
            <h2 className="font-display text-2xl tracking-[0.1em] uppercase text-[#F3ECE2] mt-0.5">
              Controls &amp; Audio
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
            aria-label="Close controls guide"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Two-column keybindings */}
        <div className="p-7 overflow-y-auto frontier-scroll grid grid-cols-1 md:grid-cols-2 gap-7">
          {CONTROL_GROUPS.map((grp) => (
            <div key={grp.heading}>
              <h3 className="font-display text-xs tracking-[0.2em] uppercase text-[#D4A359] pb-2 border-b border-[#F3ECE2]/12 mb-3">
                {grp.heading}
              </h3>
              <dl className="space-y-2.5">
                {grp.items.map(([key, desc]) => (
                  <div key={key} className="flex items-start justify-between gap-4 text-sm">
                    <dt className="font-mono-metrics text-xs text-[#F3ECE2] whitespace-nowrap shrink-0 pt-0.5">
                      {key}
                    </dt>
                    <dd className="font-narrative text-[13.5px] text-[#B6A898] text-right leading-snug">
                      {desc}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>

        {/* Audio & Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-7 py-4 border-t border-[#F3ECE2]/14 bg-[#14110F]/60">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onToggleMute}
              className="flex items-center gap-2 text-xs font-mono-metrics uppercase tracking-wider text-[#F3ECE2] hover:text-[#D4A359] cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#C84B31]" /> : <Volume2 className="w-4 h-4 text-[#D4A359]" />}
              <span>{muted ? 'Muted' : 'Procedural Audio'}</span>
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              className="w-28 accent-[#D4A359] cursor-pointer"
              aria-label="Master audio volume"
            />
            <span className="font-mono-metrics text-xs text-[#B6A898] w-10">
              {muted ? '0%' : `${Math.round(volume * 100)}%`}
            </span>
          </div>

          <div className="flex items-center gap-4">
            {onReturnToTitle && (
              <button
                type="button"
                onClick={onReturnToTitle}
                className="font-mono-metrics text-xs uppercase tracking-[0.16em] text-[#B6A898] hover:text-[#C84B31] transition-colors cursor-pointer"
              >
                Save &amp; Title Screen
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] font-display text-xs tracking-[0.18em] uppercase cursor-pointer"
            >
              Resume
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
