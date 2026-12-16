import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FolderOpen,
  FolderSync,
  HardDrive,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CURRENT_GAME_VERSION,
  SAVE_VERSION,
  buildSaveSlotRecord,
  connectSavesDirectory,
  deleteSaveSlot,
  downloadSaveFile,
  getActiveStorageMode,
  getConnectedSavesFolderName,
  getLastBackupNotice,
  listSaveSlots,
  loadSlotAsCompatibility,
  parseImportedSaveFile,
  sanitizeSlotId,
  saveToSlot,
  supportsDirectoryPicker,
  upgradeAndLoadSlot,
  type SaveSlotRecord,
  type SaveStorageMode,
} from '../engine/storage';
import type { SaveSnapshot } from '../engine/types';

export interface SaveLoadModalProps {
  open: boolean;
  mode: 'save' | 'load';
  canSave: boolean;
  currentRegionName: string;
  currentChapterNumeral: string;
  currentClockLabel: string;
  onClose: () => void;
  onSwitchMode: (mode: 'save' | 'load') => void;
  onExportSnapshot: (slotName?: string) => SaveSnapshot | null;
  onLoadSnapshot: (snapshot: SaveSnapshot, readOnlyCompat: boolean) => void;
  onSavesChanged?: (count: number) => void;
}

const CHAPTER_NUMERALS: Record<number, string> = {
  1: 'Chapter I',
  2: 'Chapter II',
  3: 'Chapter III',
  4: 'Chapter IV',
  5: 'Chapter V',
  6: 'Free Roam',
};

function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return 'Unknown Date';
  }
}

function defaultSlotName(regionName: string, chapterNumeral: string): string {
  const cleanRegion = regionName.replace(/\s+/g, ' ').trim() || 'Red Mesa';
  const cleanChapter = chapterNumeral.replace(/\s+/g, ' ').trim() || 'Chapter I';
  return `${cleanRegion} - ${cleanChapter}`;
}

export const SaveLoadModal: React.FC<SaveLoadModalProps> = ({
  open,
  mode,
  canSave,
  currentRegionName,
  currentChapterNumeral,
  currentClockLabel,
  onClose,
  onSwitchMode,
  onExportSnapshot,
  onLoadSnapshot,
  onSavesChanged,
}) => {
  const [slots, setSlots] = useState<SaveSlotRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<SaveStorageMode>('local');
  const [linkedFolderName, setLinkedFolderName] = useState<string | null>(null);
  const [newSaveName, setNewSaveName] = useState('');
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<SaveSlotRecord | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'warn' | 'error'; text: string } | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshSlots = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listSaveSlots();
      setSlots(list);
      setStorageMode(getActiveStorageMode());
      setLinkedFolderName(getConnectedSavesFolderName());
      onSavesChanged?.(list.length);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to read Saves folder.',
      });
    } finally {
      setLoading(false);
    }
  }, [onSavesChanged]);

  useEffect(() => {
    if (!open) return;
    setBanner(null);
    setConfirmDeleteId(null);
    setConfirmOverwriteId(null);
    setPendingImport(null);
    if (mode === 'save') {
      setNewSaveName(defaultSlotName(currentRegionName, currentChapterNumeral));
    }
    void refreshSlots();
  }, [open, mode, currentRegionName, currentChapterNumeral, refreshSlots]);

  if (!open) return null;

  const activeMode: 'save' | 'load' = canSave ? mode : 'load';
  const showFolderLinkBtn = storageMode !== 'disk' && supportsDirectoryPicker();

  const handleLinkFolder = async () => {
    const result = await connectSavesDirectory();
    if (!result.ok) {
      if (result.error && result.error !== 'Folder selection canceled.') {
        setBanner({ kind: 'error', text: result.error });
      }
      return;
    }
    setLinkedFolderName(result.folderName ?? 'Saves');
    setBanner({
      kind: 'success',
      text: `Linked local folder "${result.folderName ?? 'Saves'}" for direct JSON saves & backups.`,
    });
    await refreshSlots();
  };

  const handleCreateSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSave) return;
    const trimmed = newSaveName.trim() || defaultSlotName(currentRegionName, currentChapterNumeral);
    const snap = onExportSnapshot(trimmed);
    if (!snap) {
      setBanner({ kind: 'error', text: 'Game engine is not ready to capture a save snapshot.' });
      return;
    }
    setBusySlotId('__new__');
    setBanner(null);
    try {
      const saved = await saveToSlot(trimmed, snap);
      setConfirmOverwriteId(null);
      setBanner({
        kind: 'success',
        text: `Saved "${saved.slotName}" to ${
          saved.storageMode === 'disk'
            ? `Saves/${saved.slotId}.json`
            : saved.storageMode === 'directory'
              ? `${linkedFolderName ?? 'Saves'}/${saved.slotId}.json`
              : `Browser Storage (${saved.slotId}.json)`
        } (v${CURRENT_GAME_VERSION}).`,
      });
      await refreshSlots();
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to write save slot.',
      });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleOverwriteSlot = async (slot: SaveSlotRecord) => {
    if (!canSave) return;
    if (confirmOverwriteId !== slot.slotId) {
      setConfirmOverwriteId(slot.slotId);
      setConfirmDeleteId(null);
      return;
    }
    const snap = onExportSnapshot(slot.slotName);
    if (!snap) {
      setBanner({ kind: 'error', text: 'Game engine is not ready to capture a save snapshot.' });
      return;
    }
    setBusySlotId(slot.slotId);
    setBanner(null);
    try {
      const saved = await saveToSlot(slot.slotName, snap, slot.slotId);
      setConfirmOverwriteId(null);
      setBanner({
        kind: 'success',
        text: `Overwrote "${saved.slotName}" (${saved.slotId}.json · v${CURRENT_GAME_VERSION}).`,
      });
      await refreshSlots();
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to overwrite save slot.',
      });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleQuickExportCurrent = () => {
    const trimmed = newSaveName.trim() || defaultSlotName(currentRegionName, currentChapterNumeral);
    const snap = onExportSnapshot(trimmed);
    if (!snap) {
      setBanner({ kind: 'error', text: 'Game engine is not ready to export a snapshot.' });
      return;
    }
    downloadSaveFile(snap, trimmed);
    setBanner({
      kind: 'success',
      text: `Downloaded "${sanitizeSlotId(trimmed) || 'red_mesa_save'}.json" to your browser downloads.`,
    });
  };

  const handleLoadCurrentSlot = (slot: SaveSlotRecord) => {
    const snap = loadSlotAsCompatibility(slot);
    onLoadSnapshot(snap, false);
  };

  const handleUpgradeAndPlay = async (slot: SaveSlotRecord) => {
    setBusySlotId(slot.slotId);
    setBanner(null);
    try {
      const upgraded = await upgradeAndLoadSlot(slot);
      const backupInfo = getLastBackupNotice();
      setPendingImport(null);
      if (backupInfo) {
        setBanner({
          kind: 'success',
          text: `Backup preserved at ${backupInfo}. Upgraded to v${CURRENT_GAME_VERSION}.`,
        });
      }
      onLoadSnapshot(upgraded, false);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to upgrade legacy save.',
      });
    } finally {
      setBusySlotId(null);
    }
  };

  const handlePlayOriginalCompat = (slot: SaveSlotRecord) => {
    const compatSnap = loadSlotAsCompatibility(slot);
    setPendingImport(null);
    onLoadSnapshot(compatSnap, true);
  };

  const handleDeleteSlot = async (slot: SaveSlotRecord) => {
    if (confirmDeleteId !== slot.slotId) {
      setConfirmDeleteId(slot.slotId);
      setConfirmOverwriteId(null);
      return;
    }
    setBusySlotId(slot.slotId);
    setBanner(null);
    try {
      await deleteSaveSlot(slot.slotId);
      setConfirmDeleteId(null);
      setBanner({
        kind: 'warn',
        text: `Removed save slot "${slot.slotName}" (${slot.slotId}.json).`,
      });
      await refreshSlots();
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete save slot.',
      });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBanner(null);
    try {
      const text = await file.text();
      const parsed = parseImportedSaveFile(text);
      const baseName = file.name.replace(/\.json$/i, '').trim() || 'Imported Save';
      const slotId = sanitizeSlotId(parsed.slotName || baseName) || `import_${Date.now()}`;
      const record = buildSaveSlotRecord(
        slotId,
        {
          ...parsed,
          slotName: parsed.slotName || baseName,
        },
        storageMode
      );

      if (record.isLegacy) {
        setPendingImport(record);
        setBanner({
          kind: 'warn',
          text: `Imported legacy save "${record.slotName}" (v${record.gameVersion} · Schema v${record.schemaVersion}). Choose Upgrade & Play or Play Original below.`,
        });
      } else {
        const saved = await saveToSlot(record.slotName, record.snapshot, record.slotId);
        setPendingImport(null);
        setBanner({
          kind: 'success',
          text: `Imported "${saved.slotName}" into ${
            saved.storageMode === 'disk' ? `Saves/${saved.slotId}.json` : `${saved.slotId}.json`
          }.`,
        });
        await refreshSlots();
      }
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not import save file.',
      });
    }
  };

  const storageBadge =
    storageMode === 'disk' ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#253121]/85 border border-[#74a85a]/45 font-mono-metrics text-[10px] tracking-[0.14em] uppercase text-[#b8df9f]">
        <HardDrive className="w-3 h-3" />
        <span>Saves/ Disk Folder</span>
      </span>
    ) : storageMode === 'directory' ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#2D2418]/90 border border-[#D4A359]/50 font-mono-metrics text-[10px] tracking-[0.14em] uppercase text-[#E9C37E]">
        <FolderSync className="w-3 h-3" />
        <span>Linked: {linkedFolderName ?? 'Saves'}/</span>
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#1F1A16] border border-[#F3ECE2]/18 font-mono-metrics text-[10px] tracking-[0.14em] uppercase text-[#C7B9A8]">
        <HardDrive className="w-3 h-3 text-[#D4A359]" />
        <span>Browser Save Store</span>
      </span>
    );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#120F0D]/84 backdrop-blur-[4px] p-4 md:p-6 pointer-events-auto">
      <div className="hud-panel-solid w-[780px] max-w-[96vw] max-h-[88vh] rounded-sm border border-[#F3ECE2]/18 animate-modal-enter overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#F3ECE2]/12 bg-[#14110F] flex items-center justify-between gap-4">
          <div>
            <div className="font-mono-metrics text-[10px] tracking-[0.26em] uppercase text-[#D4A359]">
              Red Mesa Ledger · v{CURRENT_GAME_VERSION} (Schema v{SAVE_VERSION})
            </div>
            <h2 className="font-display text-xl tracking-[0.18em] uppercase text-[#F3ECE2] mt-0.5">
              {!canSave
                ? 'Choose Save File'
                : activeMode === 'save'
                  ? 'Save Journey'
                  : 'Load Journey'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {storageBadge}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-sm bg-[#1E1916] hover:bg-[#2A221D] border border-[#F3ECE2]/14 text-[#C7B9A8] hover:text-[#F3ECE2] transition-colors cursor-pointer"
              aria-label="Close Save and Load Menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs & Utility Bar */}
        <div className="px-6 py-3 border-b border-[#F3ECE2]/10 bg-[#1A1512] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {canSave && (
              <button
                type="button"
                onClick={() => onSwitchMode('save')}
                className={`flex items-center gap-2 px-4 py-2 rounded-sm border font-display text-[11px] tracking-[0.16em] uppercase transition-colors cursor-pointer ${
                  activeMode === 'save'
                    ? 'bg-[#C84B31] text-[#F3ECE2] border-[#e36c52]/70'
                    : 'bg-[#14110F] hover:bg-[#241D17] text-[#C7B9A8] hover:text-[#F3ECE2] border-[#F3ECE2]/14'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Game</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSwitchMode('load')}
              className={`flex items-center gap-2 px-4 py-2 rounded-sm border font-display text-[11px] tracking-[0.16em] uppercase transition-colors cursor-pointer ${
                activeMode === 'load'
                  ? 'bg-[#C84B31] text-[#F3ECE2] border-[#e36c52]/70'
                  : 'bg-[#14110F] hover:bg-[#241D17] text-[#C7B9A8] hover:text-[#F3ECE2] border-[#F3ECE2]/14'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{canSave ? `Load Game (${slots.length})` : `Saves Folder (${slots.length})`}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {showFolderLinkBtn && (
              <button
                type="button"
                onClick={handleLinkFolder}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#261E16] hover:bg-[#33281D] border border-[#D4A359]/45 font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#E9C37E] transition-colors cursor-pointer"
                title="Link your local Saves/ folder directly when running standalone HTML"
              >
                <FolderSync className="w-3.5 h-3.5" />
                <span>{linkedFolderName ? 'Change Saves Folder' : 'Link Saves Folder'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#14110F] hover:bg-[#241D17] border border-[#F3ECE2]/14 hover:border-[#D4A359]/50 font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#E6DDD2] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Import .json</span>
            </button>

            <button
              type="button"
              onClick={() => void refreshSlots()}
              disabled={loading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-[#14110F] hover:bg-[#241D17] border border-[#F3ECE2]/14 text-[#C7B9A8] hover:text-[#F3ECE2] transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh Saves folder"
              aria-label="Refresh Saves folder"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportFileChange(e)}
              className="hidden"
            />
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-[#1E1916]">
          {/* Status / Feedback Banner */}
          {banner && (
            <div
              className={`px-4 py-3 rounded-sm border flex items-start gap-2.5 text-xs font-narrative ${
                banner.kind === 'success'
                  ? 'bg-[#1B2619]/90 border-[#74a85a]/45 text-[#cde8be]'
                  : banner.kind === 'warn'
                    ? 'bg-[#2C2113]/90 border-[#D4A359]/55 text-[#f0d092]'
                    : 'bg-[#301613]/90 border-[#C84B31]/60 text-[#f3b5a6]'
              }`}
            >
              {banner.kind === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#8cc96e]" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D4A359]" />
              )}
              <span className="leading-relaxed">{banner.text}</span>
            </div>
          )}

          {/* Create New Save Slot Form (Save Mode) */}
          {activeMode === 'save' && canSave && (
            <form
              onSubmit={(e) => void handleCreateSave(e)}
              className="p-4 rounded-sm bg-[#14110F] border border-[#D4A359]/35 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display text-xs tracking-[0.16em] uppercase text-[#F3ECE2]">
                    Create New Save in Saves/
                  </div>
                  <div className="font-mono-metrics text-[10px] text-[#B6A898] mt-0.5">
                    Current: {currentRegionName} · {currentChapterNumeral} · {currentClockLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleQuickExportCurrent}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#1E1916] hover:bg-[#2A221D] border border-[#F3ECE2]/14 font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#C7B9A8] hover:text-[#F3ECE2] transition-colors cursor-pointer"
                >
                  <Download className="w-3 h-3 text-[#D4A359]" />
                  <span>Export .json Copy</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={newSaveName}
                  maxLength={60}
                  onChange={(e) => setNewSaveName(e.target.value)}
                  placeholder="Enter save name (e.g. Drybone Gulch Camp)"
                  className="flex-1 px-3.5 py-2.5 rounded-sm bg-[#1E1916] border border-[#F3ECE2]/18 focus:border-[#D4A359] focus:outline-none font-narrative text-sm text-[#F3ECE2] placeholder:text-[#8E8072]"
                />
                <button
                  type="submit"
                  disabled={busySlotId !== null}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-sm bg-[#C84B31] hover:bg-[#d8583d] disabled:opacity-50 text-[#F3ECE2] border border-[#e36c52]/70 font-display text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{busySlotId === '__new__' ? 'Saving...' : 'Save Now'}</span>
                </button>
              </div>

              <div className="font-mono-metrics text-[10px] text-[#9A8E80]">
                File: Saves/{sanitizeSlotId(newSaveName || 'frontier_save') || 'frontier_save'}.json
                · Tagged with v{CURRENT_GAME_VERSION} (Schema v{SAVE_VERSION}) for future-proof upgrades
              </div>
            </form>
          )}

          {/* Pending Imported Legacy Save Review Card */}
          {pendingImport && (
            <div className="p-4 rounded-sm bg-[#271E13] border border-[#D4A359]/65 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-sm bg-[#D4A359]/20 border border-[#D4A359]/60 font-mono-metrics text-[10px] tracking-[0.14em] uppercase text-[#F2CB80]">
                    Imported · Legacy v{pendingImport.gameVersion}
                  </span>
                  <span className="font-display text-sm tracking-[0.12em] uppercase text-[#F3ECE2]">
                    {pendingImport.slotName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingImport(null)}
                  className="font-mono-metrics text-[10px] uppercase tracking-[0.14em] text-[#C7B9A8] hover:text-[#F3ECE2] cursor-pointer"
                >
                  Dismiss
                </button>
              </div>

              <p className="font-narrative text-xs text-[#E4D5C0] leading-relaxed">
                This imported save was created on an older build (v{pendingImport.gameVersion}, Schema v
                {pendingImport.schemaVersion}). You can upgrade it into your Saves folder while keeping an
                untouched backup copy in <span className="font-mono-metrics text-[#F2CB80]">Saves/backups/</span>,
                or play it in read-only compatibility mode without writing to disk.
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busySlotId !== null}
                  onClick={() => void handleUpgradeAndPlay(pendingImport)}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-sm bg-[#D4A359] hover:bg-[#e0b26a] text-[#14110F] font-display text-[11px] tracking-[0.14em] uppercase font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Upgrade &amp; Play (Keeps Backup)</span>
                </button>
                <button
                  type="button"
                  disabled={busySlotId !== null}
                  onClick={() => handlePlayOriginalCompat(pendingImport)}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-sm bg-[#14110F] hover:bg-[#241D17] text-[#F3ECE2] border border-[#D4A359]/50 font-display text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Play Original (No Overwrite)</span>
                </button>
              </div>
            </div>
          )}

          {/* Save Slots List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-mono-metrics text-[11px] tracking-[0.22em] uppercase text-[#C7B9A8]">
                {activeMode === 'save' ? 'Existing Save Slots (Click to Overwrite)' : 'Saved Journeys in Saves/'}
              </h3>
              <span className="font-mono-metrics text-[10px] text-[#9A8E80]">
                {slots.length} {slots.length === 1 ? 'file' : 'files'} · Sorted newest first
              </span>
            </div>

            {loading && slots.length === 0 ? (
              <div className="py-12 text-center font-narrative text-sm text-[#B6A898] border border-dashed border-[#F3ECE2]/14 rounded-sm bg-[#14110F]/55">
                Scanning Saves/ folder...
              </div>
            ) : slots.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-2 border border-dashed border-[#F3ECE2]/16 rounded-sm bg-[#14110F]/55">
                <FolderOpen className="w-7 h-7 text-[#D4A359]/70 mx-auto" />
                <div className="font-display text-sm tracking-[0.14em] uppercase text-[#E6DDD2]">
                  No Save Files Found
                </div>
                <p className="font-narrative text-xs text-[#B6A898] max-w-md mx-auto leading-relaxed">
                  {activeMode === 'save'
                    ? 'Use the form above to write your first versioned save file into the Saves/ folder.'
                    : 'Start a journey and save from the Pause Menu, or click Import .json above to load a Red Mesa save file.'}
                </p>
              </div>
            ) : (
              slots.map((slot) => {
                const chapterLabel = CHAPTER_NUMERALS[slot.chapter] ?? `Chapter ${slot.chapter}`;
                const isBusy = busySlotId === slot.slotId;
                const confirmingDelete = confirmDeleteId === slot.slotId;
                const confirmingOverwrite = confirmOverwriteId === slot.slotId;

                return (
                  <div
                    key={slot.slotId}
                    className={`p-4 rounded-sm border transition-colors ${
                      slot.isLegacy
                        ? 'bg-[#211A14] border-[#D4A359]/45'
                        : 'bg-[#14110F]/92 border-[#F3ECE2]/14 hover:border-[#D4A359]/40'
                    }`}
                  >
                    {/* Top Row: Name + Version Badge + Timestamp */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm tracking-[0.12em] uppercase text-[#F3ECE2]">
                            {slot.slotName}
                          </span>

                          {slot.isLegacy ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#D4A359]/20 border border-[#D4A359]/60 font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#F2CB80]">
                              <AlertTriangle className="w-3 h-3" />
                              <span>Legacy v{slot.gameVersion}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#232C1E] border border-[#74a85a]/40 font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#b8df9f]">
                              <span>v{slot.gameVersion}</span>
                            </span>
                          )}

                          <span className="font-mono-metrics text-[10px] text-[#8E8072]">
                            {slot.slotId}.json
                          </span>
                        </div>

                        {/* Metadata Row */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-metrics text-[11px] text-[#C7B9A8]">
                          <span className="text-[#D4A359]">{chapterLabel}</span>
                          <span>·</span>
                          <span>{slot.regionName}</span>
                          <span>·</span>
                          <span>${slot.money}</span>
                          <span>·</span>
                          <span>{slot.completionPercent}% Complete</span>
                        </div>
                      </div>

                      <div className="font-mono-metrics text-[10px] text-[#9A8E80]">
                        {formatTimestamp(slot.savedAt)}
                      </div>
                    </div>

                    {/* Legacy Explanation Note */}
                    {slot.isLegacy && activeMode === 'load' && (
                      <div className="mt-2.5 px-3 py-2 rounded-sm bg-[#14110F]/80 border border-[#D4A359]/28 font-narrative text-xs text-[#DFC9A4] leading-relaxed">
                        Created on older format (v{slot.gameVersion}, Schema v{slot.schemaVersion}).{' '}
                        <strong className="text-[#F2CB80]">Upgrade &amp; Play</strong> saves an untouched copy
                        in <span className="font-mono-metrics">Saves/backups/</span> before upgrading.{' '}
                        <strong className="text-[#F3ECE2]">Play Original</strong> loads safely in memory
                        without overwriting this file.
                      </div>
                    )}

                    {/* Action Row */}
                    <div className="mt-3 pt-3 border-t border-[#F3ECE2]/10 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {activeMode === 'save' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleOverwriteSlot(slot)}
                            className={`flex items-center gap-2 px-3.5 py-2 rounded-sm border font-display text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer disabled:opacity-50 ${
                              confirmingOverwrite
                                ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] border-[#e36c52]'
                                : 'bg-[#1E1916] hover:bg-[#2A221D] text-[#E6DDD2] border-[#D4A359]/45'
                            }`}
                          >
                            <Save className="w-3.5 h-3.5 text-[#D4A359]" />
                            <span>
                              {isBusy
                                ? 'Saving...'
                                : confirmingOverwrite
                                  ? slot.isLegacy
                                    ? 'Confirm Overwrite Legacy Slot?'
                                    : 'Confirm Overwrite?'
                                  : 'Overwrite Slot'}
                            </span>
                          </button>
                        ) : slot.isLegacy ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpgradeAndPlay(slot)}
                              className="flex items-center gap-2 px-3.5 py-2 rounded-sm bg-[#D4A359] hover:bg-[#e0b26a] text-[#14110F] font-display text-[11px] tracking-[0.14em] uppercase font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Backing Up...' : 'Upgrade & Play (Keeps Backup)'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePlayOriginalCompat(slot)}
                              className="flex items-center gap-2 px-3.5 py-2 rounded-sm bg-[#1E1916] hover:bg-[#2A221D] text-[#F3ECE2] border border-[#D4A359]/45 font-display text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-[#D4A359]" />
                              <span>Play Original (No Overwrite)</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleLoadCurrentSlot(slot)}
                            className="flex items-center gap-2 px-4 py-2 rounded-sm bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] border border-[#e36c52]/70 font-display text-[11px] tracking-[0.16em] uppercase transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>Load Save</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => downloadSaveFile(slot.snapshot, slot.slotId)}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-[#1E1916] hover:bg-[#2A221D] border border-[#F3ECE2]/14 font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#C7B9A8] hover:text-[#F3ECE2] transition-colors cursor-pointer"
                          title="Export this save as a .json file"
                        >
                          <Download className="w-3 h-3 text-[#D4A359]" />
                          <span>Export</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteSlot(slot)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border font-mono-metrics text-[10px] tracking-[0.12em] uppercase transition-colors cursor-pointer disabled:opacity-50 ${
                            confirmingDelete
                              ? 'bg-[#7d2419] hover:bg-[#962b1e] border-[#C84B31] text-[#F3ECE2]'
                              : 'bg-[#1E1916] hover:bg-[#2c1713] border-[#F3ECE2]/14 hover:border-[#C84B31]/55 text-[#C7B9A8] hover:text-[#f0b4a6]'
                          }`}
                          title="Delete this save file"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{confirmingDelete ? 'Confirm Delete' : 'Delete'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#F3ECE2]/10 bg-[#14110F] flex flex-wrap items-center justify-between gap-2 font-mono-metrics text-[10px] text-[#9A8E80]">
          <span>
            {storageMode === 'disk'
              ? 'Stored directly in project Saves/ folder · Legacy upgrades auto-backup to Saves/backups/'
              : storageMode === 'directory'
                ? `Connected to local ${linkedFolderName ?? 'Saves'}/ folder · Backups saved in backups/`
                : 'Standalone mode: saved in Browser Storage · Use "Link Saves Folder" or Export .json for disk files'}
          </span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
};
