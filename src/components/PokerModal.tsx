import React, { useState } from 'react';
import { X } from 'lucide-react';

interface PokerModalProps {
  open: boolean;
  saloonName: string;
  money: number;
  onClose: () => void;
  onHandResult: (deltaDollars: number, won: boolean) => void;
}

interface Card {
  rank: string;
  suit: '♠' | '♥' | '♦' | '♣';
  value: number;
}

const RANKS: [string, number][] = [
  ['A', 11],
  ['2', 2],
  ['3', 3],
  ['4', 4],
  ['5', 5],
  ['6', 6],
  ['7', 7],
  ['8', 8],
  ['9', 9],
  ['10', 10],
  ['J', 10],
  ['Q', 10],
  ['K', 10],
];
const SUITS: Card['suit'][] = ['♠', '♥', '♦', '♣'];

function drawRandomCard(): Card {
  const [rank, value] = RANKS[Math.floor(Math.random() * RANKS.length)];
  const suit = SUITS[Math.floor(Math.random() * SUITS.length)];
  return { rank, suit, value };
}

function handTotal(cards: Card[]): number {
  let sum = cards.reduce((acc, c) => acc + c.value, 0);
  let aces = cards.filter((c) => c.rank === 'A').length;
  while (sum > 21 && aces > 0) {
    sum -= 10;
    aces -= 1;
  }
  return sum;
}

const CardView: React.FC<{ card: Card; hidden?: boolean }> = ({ card, hidden }) => {
  const isRed = card.suit === '♥' || card.suit === '♦';
  if (hidden) {
    return (
      <div className="w-16 h-24 bg-[#6b261c] border-2 border-[#D4A359]/70 flex items-center justify-center shadow-md">
        <div className="w-11 h-18 border border-[#D4A359]/45 flex items-center justify-center font-display text-xs text-[#D4A359]">
          RM
        </div>
      </div>
    );
  }
  return (
    <div className="w-16 h-24 bg-[#f3ead8] border border-[#3d2d20] p-1.5 flex flex-col justify-between shadow-md animate-fade-up">
      <div className={`font-mono-metrics text-xs font-bold leading-none ${isRed ? 'text-[#b52a20]' : 'text-[#1c1714]'}`}>
        {card.rank}
        <span className="ml-0.5">{card.suit}</span>
      </div>
      <div className={`text-center text-2xl leading-none ${isRed ? 'text-[#b52a20]' : 'text-[#1c1714]'}`}>
        {card.suit}
      </div>
      <div className={`font-mono-metrics text-xs font-bold leading-none text-right ${isRed ? 'text-[#b52a20]' : 'text-[#1c1714]'}`}>
        {card.rank}
      </div>
    </div>
  );
};

export const PokerModal: React.FC<PokerModalProps> = ({
  open,
  saloonName,
  money,
  onClose,
  onHandResult,
}) => {
  const [wager, setWager] = useState(15);
  const [phase, setPhase] = useState<'bet' | 'play' | 'done'>('bet');
  const [playerHand, setPlayerHand] = useState<Card[]>([]);
  const [dealerHand, setDealerHand] = useState<Card[]>([]);
  const [resultMsg, setResultMsg] = useState<string>('');

  if (!open) return null;

  const deal = () => {
    if (money < wager) return;
    const p = [drawRandomCard(), drawRandomCard()];
    const d = [drawRandomCard(), drawRandomCard()];
    setPlayerHand(p);
    setDealerHand(d);
    setResultMsg('');
    if (handTotal(p) === 21) {
      setPhase('done');
      const winAmt = Math.round(wager * 1.5);
      setResultMsg(`Blackjack! You win +$${winAmt}!`);
      onHandResult(winAmt, true);
    } else {
      setPhase('play');
    }
  };

  const hit = () => {
    if (phase !== 'play') return;
    const next = [...playerHand, drawRandomCard()];
    setPlayerHand(next);
    const total = handTotal(next);
    if (total > 21) {
      setPhase('done');
      setResultMsg(`Bust (${total})! House takes $${wager}.`);
      onHandResult(-wager, false);
    } else if (total === 21) {
      standWith(next);
    }
  };

  const standWith = (pCards: Card[]) => {
    const d = [...dealerHand];
    while (handTotal(d) < 17) {
      d.push(drawRandomCard());
    }
    setDealerHand(d);
    setPhase('done');
    const pt = handTotal(pCards);
    const dt = handTotal(d);
    if (dt > 21 || pt > dt) {
      setResultMsg(`You win (${pt} vs ${dt})! +$${wager}`);
      onHandResult(wager, true);
    } else if (pt === dt) {
      setResultMsg(`Push (${pt} vs ${dt}) — Wager returned.`);
    } else {
      setResultMsg(`Dealer wins (${dt} vs ${pt}) — -$${wager}`);
      onHandResult(-wager, false);
    }
  };

  const pTotal = handTotal(playerHand);
  const dTotal = handTotal(dealerHand);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14110F]/88 p-5 pointer-events-auto">
      <div className="w-[700px] max-w-[94vw] h-[520px] max-h-[88vh] flex flex-col border border-[#D4A359]/45 bg-[#1a3324] animate-modal-enter">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-[#14110F] border-b border-[#F3ECE2]/14">
          <div>
            <div className="font-mono-metrics text-[11px] tracking-[0.22em] uppercase text-[#D4A359]">
              {saloonName} · Card Table
            </div>
            <h2 className="font-display text-xl tracking-[0.1em] uppercase text-[#F3ECE2]">
              Frontier 21 Blackjack
            </h2>
          </div>
          <div className="flex items-center gap-5">
            <span className="font-mono-metrics text-sm text-[#D4A359]">
              Bankroll: <strong className="text-[#F3ECE2]">${money}</strong>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
              aria-label="Leave card table"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Felt Table */}
        <div className="flex-1 flex flex-col justify-between p-6">
          {/* Dealer Hand */}
          <div className="flex flex-col items-center">
            <div className="font-mono-metrics text-xs uppercase tracking-[0.18em] text-[#e3d6be]/80 mb-2">
              Dealer {phase === 'done' ? `· ${dTotal}` : ''}
            </div>
            <div className="flex items-center gap-2.5 min-h-[96px]">
              {dealerHand.map((c, idx) => (
                <CardView key={idx} card={c} hidden={phase === 'play' && idx === 1} />
              ))}
            </div>
          </div>

          {/* Center Result / Table Emblem */}
          <div className="text-center">
            {resultMsg ? (
              <div className="font-display text-lg tracking-[0.1em] text-[#F3ECE2] bg-[#14110F]/80 px-5 py-2 inline-block border border-[#D4A359]/50">
                {resultMsg}
              </div>
            ) : (
              <div className="font-display text-xs tracking-[0.26em] uppercase text-[#D4A359]/60">
                Blackjack Pays 3 to 2 · Dealer Stands on 17
              </div>
            )}
          </div>

          {/* Player Hand */}
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2.5 min-h-[96px]">
              {playerHand.map((c, idx) => (
                <CardView key={idx} card={c} />
              ))}
            </div>
            <div className="font-mono-metrics text-xs uppercase tracking-[0.18em] text-[#F3ECE2] mt-2">
              Silas Vance {playerHand.length > 0 ? `· ${pTotal}` : ''}
            </div>
          </div>
        </div>

        {/* Controls Footer */}
        <div className="flex items-center justify-between px-6 py-4 bg-[#14110F] border-t border-[#F3ECE2]/14">
          <div className="flex items-center gap-2">
            <span className="font-mono-metrics text-xs text-[#B6A898] mr-1">Wager:</span>
            {[10, 15, 25, 50].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={phase === 'play'}
                onClick={() => setWager(amt)}
                className={`px-3 py-1 font-mono-metrics text-xs border cursor-pointer ${
                  wager === amt
                    ? 'bg-[#D4A359] text-[#14110F] border-[#D4A359] font-semibold'
                    : 'bg-[#1E1916] text-[#B6A898] border-[#F3ECE2]/15'
                }`}
              >
                ${amt}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {phase === 'play' ? (
              <>
                <button
                  type="button"
                  onClick={hit}
                  className="px-5 py-2 bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] font-display text-xs tracking-[0.16em] uppercase cursor-pointer"
                >
                  Hit
                </button>
                <button
                  type="button"
                  onClick={() => standWith(playerHand)}
                  className="px-5 py-2 bg-[#D4A359] hover:bg-[#e3b56c] text-[#14110F] font-display text-xs font-semibold tracking-[0.16em] uppercase cursor-pointer"
                >
                  Stand
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={money < wager}
                onClick={deal}
                className={`px-6 py-2 font-display text-xs tracking-[0.16em] uppercase cursor-pointer ${
                  money >= wager
                    ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2]'
                    : 'bg-[#2A231E] text-[#B6A898]/40 cursor-not-allowed'
                }`}
              >
                {money >= wager ? `Deal Hand ($${wager})` : 'Insufficient Dollars'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
