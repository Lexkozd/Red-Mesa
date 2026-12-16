import React from 'react';
import {
  Compass,
  FolderOpen,
  Play,
  RotateCcw,
  Settings,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface TitleScreenProps {
  ready: boolean;
  hasSave: boolean;
  saveCount?: number;
  muted: boolean;
  onContinue: () => void;
  onNewStory: () => void;
  onChooseSave: () => void;
  onOpenSettings: () => void;
  onOpenControls: () => void;
  onToggleMute: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  ready,
  hasSave,
  saveCount = 0,
  muted,
  onContinue,
  onNewStory,
  onChooseSave,
  onOpenSettings,
  onOpenControls,
  onToggleMute,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex flex-col justify-between pointer-events-auto"
      style={{
        background: ready
          ? 'linear-gradient(100deg, rgba(16, 13, 11, 0.88) 0%, rgba(16, 13, 11, 0.54) 40%, rgba(16, 13, 11, 0.08) 100%)'
          : '#14110F',
      }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-8 md:px-14 pt-7">
        <div className="flex items-center gap-2.5 font-mono-metrics text-[11px] tracking-[0.24em] uppercase text-[#C7B9A8]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#D4A359]" />
          <span>Red Mesa Territory · 1899</span>
        </div>
        <button
          type="button"
          onClick={onToggleMute}
          className="flex items-center gap-2 px-3 py-1.5 rounded-sm bg-[#14110F]/55 hover:bg-[#1E1916]/85 border border-[#F3ECE2]/12 text-[11px] font-mono-metrics tracking-[0.16em] uppercase text-[#C7B9A8] hover:text-[#F3ECE2] transition-colors cursor-pointer"
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-[#D4A359]" />}
          <span>{muted ? 'Muted' : 'Audio'}</span>
        </button>
      </div>

      {/* Main Title & Clean Action Stack */}
      <div className="px-8 md:px-14 max-w-lg my-auto">
        <div className="flex items-center gap-3 mb-3">
          <span className="h-[1px] w-8 bg-[#D4A359]" />
          <span className="font-mono-metrics text-[11px] tracking-[0.28em] uppercase text-[#D4A359]">
            Dust &amp; Redemption
          </span>
        </div>

        <h1 className="font-display text-5xl md:text-6xl font-semibold tracking-[0.08em] text-[#F3ECE2] leading-none">
          RED MESA
        </h1>

        <p className="font-narrative text-[15.5px] leading-relaxed text-[#D8CCC0] mt-5 max-w-md">
          Ride across 4.4 km of open frontier—from the Timberwolf peaks and Redrock Canyon to
          bustling rail terminals and outlaw showdowns.
        </p>

        {/* Primary & Secondary Menu Stack */}
        <div className="mt-8 w-full max-w-[330px] space-y-2.5">
          {/* Prominent Start New Campaign */}
          <button
            type="button"
            onClick={onNewStory}
            className="w-full flex items-center justify-between px-5 py-3.5 rounded-sm bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] font-display text-xs tracking-[0.18em] uppercase border border-[#e36c52]/65 transition-colors cursor-pointer shadow-lg"
          >
            <span className="flex items-center gap-3">
              <Play className="w-4 h-4 fill-current" />
              <span>Start New Campaign</span>
            </span>
            <span className="font-mono-metrics text-[10px] opacity-85">CH. I</span>
          </button>

          {/* Prominent Choose Save File */}
          <button
            type="button"
            onClick={onChooseSave}
            className="w-full flex items-center justify-between px-5 py-3.5 rounded-sm bg-[#1A1512]/92 hover:bg-[#261F1A] text-[#F3ECE2] font-display text-xs tracking-[0.18em] uppercase border border-[#D4A359]/50 hover:border-[#D4A359]/85 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <FolderOpen className="w-4 h-4 text-[#D4A359]" />
              <span>Choose Save File</span>
            </span>
            {saveCount > 0 ? (
              <span className="px-2 py-0.5 rounded-sm bg-[#D4A359]/20 border border-[#D4A359]/55 font-mono-metrics text-[10px] tracking-[0.12em] text-[#F2CB80]">
                {saveCount} {saveCount === 1 ? 'SAVE' : 'SAVES'}
              </span>
            ) : (
              <span className="font-mono-metrics text-[10px] text-[#B6A898]">SAVES/</span>
            )}
          </button>

          {/* Optional Secondary Continue Latest */}
          {hasSave && (
            <button
              type="button"
              onClick={onContinue}
              className="w-full flex items-center justify-between px-4 py-2.5 rounded-sm bg-[#14110F]/75 hover:bg-[#231C17] text-[#E6DDD2] hover:text-[#F3ECE2] font-display text-[11px] tracking-[0.16em] uppercase border border-[#F3ECE2]/14 hover:border-[#D4A359]/45 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <RotateCcw className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Continue Latest</span>
              </span>
              <span className="font-mono-metrics text-[10px] text-[#B6A898]">RESUME</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-[#14110F]/70 hover:bg-[#231C17] text-[#E6DDD2] font-display text-[11px] tracking-[0.16em] uppercase border border-[#F3ECE2]/14 hover:border-[#D4A359]/45 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              onClick={onOpenControls}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-[#14110F]/70 hover:bg-[#231C17] text-[#C7B9A8] hover:text-[#F3ECE2] font-display text-[11px] tracking-[0.16em] uppercase border border-[#F3ECE2]/14 hover:border-[#D4A359]/45 transition-colors cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Controls</span>
            </button>
          </div>
        </div>
      </div>

      {/* Minimal Bottom Footer */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-8 md:px-14 pb-6 text-[11px] font-mono-metrics text-[#B6A898]/80">
        <div className="flex items-center gap-2">
          <Compass className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>4.4 km Open Frontier · Timberwolf Range · Twin-Track Express</span>
        </div>
        <div>5 Chapters · Versioned Saves/</div>
      </div>
    </div>
  );
};
