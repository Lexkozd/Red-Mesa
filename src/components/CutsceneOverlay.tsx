import React from 'react';

interface CutsceneOverlayProps {
  active: boolean;
  chapterNumeral?: string;
  title?: string;
  speaker: string;
  text: string;
  shotIndex: number;
  shotCount: number;
  onAdvance: () => void;
  onSkip: () => void;
}

export const CutsceneOverlay: React.FC<CutsceneOverlayProps> = ({
  active,
  chapterNumeral,
  title,
  speaker,
  text,
  shotIndex,
  shotCount,
  onAdvance,
  onSkip,
}) => {
  return (
    <div
      className={`fixed inset-0 z-40 pointer-events-none flex flex-col justify-between ${
        active ? '' : 'invisible'
      }`}
    >
      {/* Top widescreen letterbox bar (300ms compositor-only transform) */}
      <div
        className="letterbox-bar-top w-full h-[11.5vh] min-h-[72px] bg-[#0B0908] border-b border-[#F3ECE2]/10 flex items-center justify-between px-8 pointer-events-auto"
        style={{
          transform: active ? 'translateY(0%)' : 'translateY(-100%)',
        }}
      >
        <div className="flex items-baseline gap-4">
          {chapterNumeral && (
            <span className="font-mono-metrics text-xs tracking-[0.24em] uppercase text-[#D4A359]">
              {chapterNumeral}
            </span>
          )}
          {title && (
            <span className="font-display text-base md:text-lg tracking-[0.12em] uppercase text-[#F3ECE2]">
              {title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-5 font-mono-metrics text-xs text-[#B6A898]">
          <span>
            Scene {shotIndex + 1} / {shotCount}
          </span>
          <button
            type="button"
            onClick={onSkip}
            className="uppercase tracking-[0.18em] text-[#B6A898] hover:text-[#F3ECE2] transition-colors cursor-pointer"
          >
            [Esc] Skip
          </button>
        </div>
      </div>

      {/* Clickable middle cinema area to advance smoothly */}
      {active && (
        <button
          type="button"
          aria-label="Advance cutscene"
          onClick={onAdvance}
          className="flex-1 w-full bg-transparent pointer-events-auto cursor-pointer focus:outline-none"
        />
      )}

      {/* Bottom widescreen letterbox bar with narrative prose & speaker caption */}
      <div
        className="letterbox-bar-bottom w-full min-h-[14.5vh] bg-[#0B0908] border-t border-[#F3ECE2]/10 px-8 py-5 flex flex-col items-center justify-center pointer-events-auto"
        style={{
          transform: active ? 'translateY(0%)' : 'translateY(100%)',
        }}
      >
        <div className="max-w-3xl w-full text-center">
          <div className="font-display text-xs tracking-[0.24em] uppercase text-[#D4A359] mb-1.5">
            {speaker}
          </div>
          <p className="font-narrative text-[17px] md:text-[18px] leading-relaxed text-[#F3ECE2]">
            {text}
          </p>
          <div className="mt-3 font-mono-metrics text-[11px] tracking-[0.18em] uppercase text-[#B6A898]/75">
            [Space / Click] Continue · [Esc] Skip Cutscene
          </div>
        </div>
      </div>
    </div>
  );
};
