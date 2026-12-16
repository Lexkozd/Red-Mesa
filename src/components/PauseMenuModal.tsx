import React from 'react';
import { Compass, FolderOpen, LogOut, Play, Save, Settings } from 'lucide-react';

interface PauseMenuModalProps {
  open: boolean;
  regionName: string;
  clockLabel: string;
  onResume: () => void;
  onEnterPhotoMode: () => void;
  onSaveGame: () => void;
  onLoadGame: () => void;
  onOpenSettings: () => void;
  onExitToMainMenu: () => void;
  statusMessage?: string | null;
}

export const PauseMenuModal: React.FC<PauseMenuModalProps> = ({
  open,
  regionName,
  clockLabel,
  onResume,
  onEnterPhotoMode,
  onSaveGame,
  onLoadGame,
  onOpenSettings,
  onExitToMainMenu,
  statusMessage,
}) => {
  if (!open) return null;

  const btnBase =
    'w-full flex items-center justify-between px-4 py-3 rounded-sm border font-display text-xs tracking-[0.18em] uppercase transition-colors cursor-pointer';
  const kbdClass =
    'px-1.5 py-0.5 rounded-sm bg-[#F3ECE2]/8 border border-[#F3ECE2]/14 font-mono-metrics text-[10px] text-[#C7B9A8]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#120F0D]/80 backdrop-blur-[3px] p-5 pointer-events-auto">
      <div className="hud-panel-solid w-[370px] max-w-[92vw] rounded-sm border border-[#F3ECE2]/18 animate-modal-enter overflow-hidden shadow-2xl">
        {/* Compact Header */}
        <div className="px-6 py-5 border-b border-[#F3ECE2]/12 bg-[#14110F] text-center">
          <div className="font-mono-metrics text-[10px] tracking-[0.26em] uppercase text-[#D4A359]">
            {regionName} · {clockLabel}
          </div>
          <h2 className="font-display text-xl tracking-[0.2em] uppercase text-[#F3ECE2] mt-1">
            Paused
          </h2>
        </div>

        {/* Clean Grouped Actions */}
        <div className="p-5 space-y-2 bg-[#1A1512]/96">
          <button
            type="button"
            onClick={onResume}
            className={`${btnBase} bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] border-[#e36c52]/70`}
          >
            <span className="flex items-center gap-3">
              <Play className="w-4 h-4 fill-current" />
              <span>Resume</span>
            </span>
            <span className="px-1.5 py-0.5 rounded-sm bg-black/20 font-mono-metrics text-[10px]">
              ESC
            </span>
          </button>

          <button
            type="button"
            onClick={onEnterPhotoMode}
            className={`${btnBase} bg-[#14110F]/90 hover:bg-[#241D17] text-[#F3ECE2] border-[#F3ECE2]/14 hover:border-[#D4A359]/55`}
          >
            <span className="flex items-center gap-3">
              <Compass className="w-4 h-4 text-[#D4A359]" />
              <span>Photo Mode</span>
            </span>
            <span className={kbdClass}>P</span>
          </button>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onSaveGame}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-sm bg-[#14110F]/90 hover:bg-[#241D17] text-[#E6DDD2] border border-[#F3ECE2]/14 hover:border-[#D4A359]/55 font-display text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={onLoadGame}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-sm bg-[#14110F]/90 hover:bg-[#241D17] text-[#E6DDD2] border border-[#F3ECE2]/14 hover:border-[#D4A359]/55 font-display text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Load</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`${btnBase} bg-[#14110F]/90 hover:bg-[#241D17] text-[#F3ECE2] border-[#F3ECE2]/14 hover:border-[#D4A359]/55`}
          >
            <span className="flex items-center gap-3">
              <Settings className="w-4 h-4 text-[#D4A359]" />
              <span>Settings</span>
            </span>
            <span className={kbdClass}>O</span>
          </button>

          <div className="pt-2 border-t border-[#F3ECE2]/10">
            <button
              type="button"
              onClick={onExitToMainMenu}
              className={`${btnBase} bg-transparent hover:bg-[#2c1713] text-[#d99d8e] hover:text-[#F3ECE2] border-[#C84B31]/28 hover:border-[#C84B31]/65`}
            >
              <span className="flex items-center gap-3">
                <LogOut className="w-4 h-4 text-[#C84B31]" />
                <span>Main Menu</span>
              </span>
            </button>
          </div>

          {statusMessage && (
            <div className="mt-2 px-3 py-2 rounded-sm bg-[#14110F] border border-[#D4A359]/35 font-narrative text-xs text-[#D4A359] text-center">
              {statusMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
