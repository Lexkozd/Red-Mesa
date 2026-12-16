import React from 'react';
import type { ActiveDialogueView } from '../engine/types';

interface DialogueOverlayProps {
  dialogue: ActiveDialogueView | null;
  onSelect: (optionId: string) => void;
  onClose: () => void;
}

export const DialogueOverlay: React.FC<DialogueOverlayProps> = ({
  dialogue,
  onSelect,
  onClose,
}) => {
  if (!dialogue) return null;

  return (
    <div className="fixed inset-x-0 bottom-16 z-40 flex justify-center px-4 pointer-events-none">
      <div className="hud-panel-solid w-full max-w-2xl border border-[#D4A359]/35 px-7 py-5 pointer-events-auto animate-fade-up">
        <div className="flex items-baseline justify-between gap-4 border-b border-[#F3ECE2]/12 pb-2.5">
          <div>
            <div className="font-display text-lg tracking-[0.1em] uppercase text-[#F3ECE2]">
              {dialogue.npcName}
            </div>
            <div className="font-mono-metrics text-[11px] tracking-[0.18em] uppercase text-[#D4A359]">
              {dialogue.npcRole}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="font-mono-metrics text-[11px] uppercase tracking-[0.16em] text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
          >
            [Esc] Leave
          </button>
        </div>

        <p className="font-narrative text-[16.5px] leading-relaxed text-[#F3ECE2] mt-3.5">
          {dialogue.text}
        </p>

        <div className="mt-4 flex flex-col gap-2">
          {dialogue.options.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelect(opt.id)}
              className="flex items-center justify-between gap-4 px-4 py-2.5 text-left bg-[#14110F] hover:bg-[#2A231E] border border-[#F3ECE2]/14 hover:border-[#D4A359]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <span className="font-mono-metrics text-xs text-[#D4A359]">{idx + 1}.</span>
                <span className="font-narrative text-sm text-[#F3ECE2]">{opt.label}</span>
              </div>
              {opt.tag && (
                <span className="font-mono-metrics text-[11px] tracking-wider uppercase text-[#B6A898]">
                  {opt.tag}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
