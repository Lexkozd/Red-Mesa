import React, { useEffect, useRef, useState } from 'react';

interface LoadingScreenProps {
  visible: boolean;
  progress: number; // 0..100
  stage: string;
}

const FRONTIER_TIPS = [
  'Tip: Townsfolk converse in pairs, mingle in plazas, and visit saloons — gunfire sends the streets into panic.',
  'Tip: Hold Right-Click or press [Q] to aim over the shoulder, and press [X] for Dead Eye slow-motion.',
  'Tip: Step inside any Saloon to hear ragtime piano, play Frontier Blackjack, or order whiskey at the bar.',
  'Tip: Brush [B], Feed [F], and Calm [G] your mustang to unlock Bond maneuvers like Rear-Up and Skid-Stop.',
  'Tip: Purchase a $15 ticket and press [E] beside either Express Train when it halts at any grand station.',
  'Tip: Press [P] for Photo Mode Free-Fly across the 4.4 km frontier, or [O] for custom video & FPS settings.',
];

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ visible, progress, stage }) => {
  const [tipIndex, setTipIndex] = useState(0);
  const [mounted, setMounted] = useState(visible);
  const [displayPct, setDisplayPct] = useState(0);
  const targetPctRef = useRef(0);

  const clampedTarget = Math.max(0, Math.min(100, Math.round(progress)));
  targetPctRef.current = clampedTarget;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      if (clampedTarget <= 5) {
        setDisplayPct(clampedTarget);
      }
    } else {
      const t = window.setTimeout(() => setMounted(false), 480);
      return () => window.clearTimeout(t);
    }
  }, [visible, clampedTarget]);

  // Smoothly ease the visible percentage readout & bar width so progress never looks frozen or jumpy
  useEffect(() => {
    if (!mounted) return;
    let raf = 0;
    const tick = () => {
      setDisplayPct((prev) => {
        const target = targetPctRef.current;
        if (target < prev) return target; // Reset cleanly on a new loading pass
        if (Math.abs(target - prev) < 0.35) return target;
        return prev + (target - prev) * 0.22;
      });
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [mounted]);

  useEffect(() => {
    if (!visible) return;
    const id = window.setInterval(() => {
      setTipIndex((i) => (i + 1) % FRONTIER_TIPS.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, [visible]);

  if (!mounted) return null;

  const pct = Math.max(0, Math.min(100, Math.round(displayPct)));

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between px-8 py-12 select-none transition-opacity duration-400 ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      style={{
        background:
          'radial-gradient(ellipse at 50% 38%, #261c16 0%, #17120f 58%, #0d0a08 100%)',
      }}
      role="status"
      aria-live="polite"
      aria-label="Loading Red Mesa Territory"
    >
      {/* Subtle vintage double-hairline frontier border */}
      <div className="pointer-events-none fixed inset-5 border border-[#f3ece2]/10" />
      <div className="pointer-events-none fixed inset-7 border border-[#d4a359]/14" />

      {/* Top Frontier Edition Stamp */}
      <div className="pt-4 text-center">
        <div className="font-mono-metrics text-[11px] uppercase tracking-[0.34em] text-[#d4a359]/85">
          Red Mesa Territory · 1899
        </div>
      </div>

      {/* Center Display Title & Fixed Live Progress Gauge */}
      <div className="flex flex-col items-center w-full max-w-xl text-center">
        <h1
          className="font-display text-4xl sm:text-5xl tracking-[0.14em] text-[#f3ece2] uppercase"
          style={{ textWrap: 'balance' }}
        >
          Red Mesa
        </h1>
        <div className="mt-2 font-narrative italic text-base tracking-[0.22em] text-[#d4a359]">
          Dust &amp; Redemption
        </div>

        {/* Ornamental Divider */}
        <div className="mt-7 mb-7 flex items-center gap-4 w-60">
          <div className="h-px flex-1 bg-[#d4a359]/35" />
          <div className="w-2 h-2 rotate-45 border border-[#d4a359]/75 bg-[#c84b31]/70" />
          <div className="h-px flex-1 bg-[#d4a359]/35" />
        </div>

        {/* Progress Readout & Crisp Brass Fill Bar */}
        <div className="w-full max-w-lg text-left">
          <div className="flex items-baseline justify-between gap-4 mb-2.5">
            <span className="font-narrative text-sm text-[#f3ece2]/90 tracking-wide truncate min-w-0 flex-1">
              {stage || 'Preparing Frontier World...'}
            </span>
            <span className="font-mono-metrics text-sm font-semibold tabular-nums text-[#d4a359] shrink-0">
              {pct}%
            </span>
          </div>

          <div
            className="relative w-full h-2.5 rounded-sm bg-[#241d18] border border-[#f3ece2]/18 overflow-hidden shadow-inner"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-sm relative"
              style={{
                width: `${displayPct.toFixed(1)}%`,
                background: 'linear-gradient(90deg, #b84129 0%, #d4a359 88%, #f3d59b 100%)',
                boxShadow: '0 0 12px rgba(212, 163, 89, 0.45)',
              }}
            />
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono-metrics uppercase tracking-[0.16em] text-[#9b8d7e]">
            <span>Preloading Lighting, Shaders &amp; Engines</span>
            <span className="tabular-nums">{pct < 100 ? 'Working...' : 'Ready'}</span>
          </div>
        </div>
      </div>

      {/* Bottom Frontier Field Tip */}
      <div className="pb-4 max-w-xl text-center">
        <p className="font-narrative text-sm text-[#b6a898] leading-relaxed">
          {FRONTIER_TIPS[tipIndex]}
        </p>
      </div>
    </div>
  );
};
