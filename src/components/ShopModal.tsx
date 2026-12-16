import React, { useEffect, useState } from 'react';
import { Crosshair, Package, Scissors, Shield, X } from 'lucide-react';
import {
  HORSE_BREED_LIST,
  WEAPONS,
  type HorseBreedId,
  type WeaponId,
} from '../engine/economy';
import type {
  BeardStyle,
  DesignatedShopKind,
  GameHudSnapshot,
  HatStyle,
} from '../engine/types';

export type ProvisionItemId = 'health_tonic' | 'dead_eye_elixir' | 'horse_oats' | 'gun_oil';

interface ShopModalProps {
  open: boolean;
  initialTab?: 'weapons' | 'horses' | 'tickets' | 'general' | 'barber';
  shopKind?: DesignatedShopKind | null;
  shopName?: string | null;
  hud: GameHudSnapshot;
  onClose: () => void;
  onBuyOrEquipWeapon: (id: WeaponId) => void;
  onBuyOrSelectHorse: (id: HorseBreedId) => void;
  onBuyTicket?: () => void;
  onBuyProvision?: (itemId: ProvisionItemId, cost: number, label: string) => void;
  onApplyBarberStyle?: (style: {
    beard?: BeardStyle;
    hat?: HatStyle;
    cost: number;
    label: string;
  }) => void;
}

const SHOP_SPECIALTY_META: Record<
  DesignatedShopKind,
  { badge: string; defaultTitle: string; subtitle: string }
> = {
  gunsmith: {
    badge: 'Designated Gunsmith',
    defaultTitle: 'Frontier Gunsmith',
    subtitle: 'Weapons & Ammunition · Firearms holstered inside shop',
  },
  general: {
    badge: 'General Provisions',
    defaultTitle: 'Frontier General Store',
    subtitle: 'Tonics, Rations & Trail Supplies · Buy Rail Tickets from Station Conductors',
  },
  stable: {
    badge: 'Livery Stable',
    defaultTitle: 'Frontier Livery Stable',
    subtitle: 'Horses, Saddlery & Frontier Breeds',
  },
  barber: {
    badge: 'Barber & Bathhouse',
    defaultTitle: 'Frontier Barber & Grooming',
    subtitle: 'Beard Trims & Frontier Hats',
  },
};

const GUNSMITH_WEAPONS: readonly { slotNum: number; id: WeaponId }[] = [
  { slotNum: 2, id: 'schofield' },
  { slotNum: 3, id: 'volcanic' },
  { slotNum: 4, id: 'winchester' },
  { slotNum: 5, id: 'coach_shotgun' },
];

const GENERAL_PROVISIONS: readonly {
  id: ProvisionItemId;
  name: string;
  subtitle: string;
  effect: string;
  price: number;
}[] = [
  {
    id: 'health_tonic',
    name: 'Frontier Health Tonic',
    subtitle: 'Herbal Miracle Bitters',
    effect: 'Restores Health & Health Core to 100%',
    price: 18,
  },
  {
    id: 'dead_eye_elixir',
    name: 'Dead Eye Snake Oil',
    subtitle: 'Distilled Canyon Elixir',
    effect: 'Refills Dead Eye & Core for Showdowns',
    price: 24,
  },
  {
    id: 'horse_oats',
    name: 'Sweet Oats & Apple Ration',
    subtitle: 'Saddlebag Feed Tin',
    effect: 'Restores Horse Stamina, Calmness & +Bond XP',
    price: 14,
  },
  {
    id: 'gun_oil',
    name: 'Gunsmith Oil & Brass Polish',
    subtitle: 'Field Maintenance Kit',
    effect: 'Refills Active Firearm Magazine & Cleans Action',
    price: 16,
  },
];

const BARBER_BEARDS: readonly { id: BeardStyle; label: string; desc: string; price: number }[] = [
  { id: 'stubble', label: 'Trail Stubble', desc: 'Weathered three-day frontier scruff', price: 10 },
  { id: 'clean', label: 'Clean Shaven', desc: 'Hot-towel straight-razor shave', price: 12 },
  { id: 'full_beard', label: 'Full Outlaw Beard', desc: 'Thick mountain-man winter trim', price: 15 },
  { id: 'mustache', label: 'Sheriff Mustache', desc: 'Waxed Victorian handlebar trim', price: 14 },
];

const BARBER_HATS: readonly { id: HatStyle; label: string; desc: string; price: number }[] = [
  { id: 'black_stetson', label: 'Black Stetson', desc: 'Classic wide-brim charcoal gunslinger hat', price: 20 },
  { id: 'tan_rancher', label: 'Tan Rancher', desc: 'Sun-bleached cattleman felt crown', price: 22 },
  { id: 'cavalry', label: 'Cavalry Slouch', desc: 'Campaign-pinned frontier officer brim', price: 25 },
];

function resolveShopKind(
  shopKind?: DesignatedShopKind | null,
  hudKind?: DesignatedShopKind | null,
  initialTab?: ShopModalProps['initialTab']
): DesignatedShopKind {
  if (shopKind) return shopKind;
  if (hudKind) return hudKind;
  if (initialTab === 'horses') return 'stable';
  if (initialTab === 'general') return 'general';
  if (initialTab === 'barber') return 'barber';
  return 'gunsmith';
}

export const ShopModal: React.FC<ShopModalProps> = ({
  open,
  initialTab,
  shopKind = null,
  shopName = null,
  hud,
  onClose,
  onBuyOrEquipWeapon,
  onBuyOrSelectHorse,
  onBuyProvision,
  onApplyBarberStyle,
}) => {
  const [activeKind, setActiveKind] = useState<DesignatedShopKind>(() =>
    resolveShopKind(shopKind, hud.activeShopKind, initialTab)
  );
  const [recentNotice, setRecentNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setActiveKind(resolveShopKind(shopKind, hud.activeShopKind, initialTab));
      setRecentNotice(null);
    }
  }, [open, shopKind, hud.activeShopKind, initialTab]);

  if (!open) return null;

  const meta = SHOP_SPECIALTY_META[activeKind];
  const resolvedShopName = shopName || hud.activeShopName || meta.defaultTitle;

  const SpecialtyIcon =
    activeKind === 'gunsmith'
      ? Crosshair
      : activeKind === 'stable'
      ? Shield
      : activeKind === 'barber'
      ? Scissors
      : Package;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14110F]/90 p-5 pointer-events-auto">
      <div className="hud-panel-solid w-[900px] max-w-[94vw] h-[610px] max-h-[86vh] flex flex-col border border-[#F3ECE2]/18 animate-modal-enter">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-7 py-5 border-b border-[#F3ECE2]/14 bg-[#14110F]">
          <div className="flex items-center gap-5">
            <div>
              <div className="font-mono-metrics text-[11px] tracking-[0.24em] uppercase text-[#D4A359] flex items-center gap-2">
                <SpecialtyIcon className="w-3.5 h-3.5" />
                <span>{meta.badge}</span>
              </div>
              <h2 className="font-display text-2xl tracking-[0.1em] uppercase text-[#F3ECE2] mt-0.5">
                {resolvedShopName}
              </h2>
              <div className="font-narrative text-xs text-[#B6A898] mt-0.5">{meta.subtitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-5">
            <div className="font-mono-metrics text-sm text-[#D4A359]">
              Balance: <span className="text-[#F3ECE2] font-semibold">${hud.money}</span>
              <span className="mx-2 text-[#F3ECE2]/25">·</span>
              <span className="text-[#B6A898] text-xs">
                {hud.trainTickets} Rail Ticket{hud.trainTickets === 1 ? '' : 's'}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
              aria-label="Close shop"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body — strictly filtered to this shop's specialty */}
        <div className="p-7 overflow-y-auto frontier-scroll flex-1">
          {recentNotice && (
            <div className="mb-4 px-4 py-2.5 bg-[#D4A359]/12 border border-[#D4A359]/45 font-mono-metrics text-xs text-[#D4A359]">
              {recentNotice}
            </div>
          )}

          {activeKind === 'gunsmith' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {GUNSMITH_WEAPONS.map(({ slotNum, id }) => {
                const w = WEAPONS[id];
                const owned = hud.ownedWeapons.includes(w.id);
                const equipped = hud.equippedSlot === w.id;
                const canAfford = hud.money >= w.price;
                return (
                  <div
                    key={w.id}
                    className={`p-5 bg-[#14110F] border flex flex-col justify-between gap-4 ${
                      equipped ? 'border-[#D4A359]' : 'border-[#F3ECE2]/14'
                    }`}
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-display text-base tracking-[0.08em] uppercase text-[#F3ECE2]">
                          {w.name}
                        </h3>
                        <span className="font-mono-metrics text-xs text-[#D4A359]">
                          {owned ? `Owned · Slot [${slotNum}]` : `$${w.price}`}
                        </span>
                      </div>
                      <p className="font-narrative text-xs text-[#B6A898] mt-1">{w.subtitle}</p>
                      <div className="mt-3 grid grid-cols-3 gap-2 font-mono-metrics text-[11px] text-[#B6A898]">
                        <div>
                          Capacity <span className="text-[#F3ECE2]">{w.maxAmmo}</span>
                        </div>
                        <div>
                          Damage <span className="text-[#F3ECE2]">{w.damageBody}</span>
                        </div>
                        <div>
                          Range <span className="text-[#F3ECE2]">{w.range}m</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!owned && !canAfford}
                      onClick={() => onBuyOrEquipWeapon(w.id)}
                      className={`w-full py-2 font-display text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer ${
                        equipped
                          ? 'bg-[#2A231E] text-[#D4A359] border border-[#D4A359]/40'
                          : owned
                          ? 'bg-[#1E1916] hover:bg-[#2A231E] text-[#F3ECE2] border border-[#F3ECE2]/20'
                          : canAfford
                          ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2]'
                          : 'bg-[#1E1916] text-[#B6A898]/40 cursor-not-allowed'
                      }`}
                    >
                      {owned
                        ? 'Owned · Draw Outside [Tab]'
                        : `Purchase · $${w.price}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeKind === 'general' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {GENERAL_PROVISIONS.map((item) => {
                  const canAfford = hud.money >= item.price;
                  return (
                    <div
                      key={item.id}
                      className="p-5 bg-[#14110F] border border-[#F3ECE2]/14 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="font-display text-base tracking-[0.08em] uppercase text-[#F3ECE2]">
                            {item.name}
                          </h3>
                          <span className="font-mono-metrics text-xs text-[#D4A359]">
                            ${item.price}
                          </span>
                        </div>
                        <p className="font-narrative text-xs text-[#B6A898] mt-1">
                          {item.subtitle}
                        </p>
                        <div className="mt-3 font-mono-metrics text-[11px] text-[#F3ECE2]/85">
                          {item.effect}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => {
                          if (!canAfford) return;
                          if (onBuyProvision) {
                            onBuyProvision(item.id, item.price, item.name);
                          }
                          setRecentNotice(`Purchased ${item.name} (-$${item.price})`);
                        }}
                        className={`w-full py-2 font-display text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer ${
                          canAfford
                            ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2]'
                            : 'bg-[#1E1916] text-[#B6A898]/40 cursor-not-allowed'
                        }`}
                      >
                        Purchase · ${item.price}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="p-4 bg-[#14110F]/80 border border-[#F3ECE2]/10 font-narrative text-xs text-[#B6A898]">
                Looking for <span className="text-[#D4A359]">Express Train Tickets</span>? Speak
                with the <span className="text-[#F3ECE2]">Station Conductor</span> on any of the 4
                railway station platforms.
              </div>
            </div>
          )}

          {activeKind === 'stable' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {HORSE_BREED_LIST.map((h) => {
                const owned = hud.ownedHorses.includes(h.id);
                const active = hud.activeHorseBreed === h.id;
                const canAfford = hud.money >= h.price;
                return (
                  <div
                    key={h.id}
                    className={`p-5 bg-[#14110F] border flex flex-col justify-between gap-4 ${
                      active ? 'border-[#D4A359]' : 'border-[#F3ECE2]/14'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="w-5 h-5 border border-[#F3ECE2]/35 shrink-0"
                            style={{ backgroundColor: h.coatHex }}
                          />
                          <div>
                            <h3 className="font-display text-base tracking-[0.08em] uppercase text-[#F3ECE2]">
                              {h.name}
                            </h3>
                            <div className="font-mono-metrics text-[11px] text-[#D4A359]">
                              {h.breed}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-metrics text-xs text-[#F3ECE2]">
                          {owned ? 'Owned' : `$${h.price}`}
                        </span>
                      </div>

                      <p className="font-narrative text-xs text-[#B6A898] mt-2.5 leading-relaxed">
                        {h.description}
                      </p>

                      <div className="mt-3 grid grid-cols-3 gap-2 font-mono-metrics text-[11px] text-[#B6A898]">
                        <div>
                          Speed <span className="text-[#F3ECE2]">{Math.round(h.speedMult * 100)}%</span>
                        </div>
                        <div>
                          Endurance{' '}
                          <span className="text-[#F3ECE2]">
                            {Math.round((2 - h.staminaEff) * 100)}%
                          </span>
                        </div>
                        <div>
                          Agility <span className="text-[#F3ECE2]">{Math.round(h.turnMult * 100)}%</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!owned && !canAfford}
                      onClick={() => onBuyOrSelectHorse(h.id)}
                      className={`w-full py-2 font-display text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#2A231E] text-[#D4A359] border border-[#D4A359]/40'
                          : owned
                          ? 'bg-[#1E1916] hover:bg-[#2A231E] text-[#F3ECE2] border border-[#F3ECE2]/20'
                          : canAfford
                          ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2]'
                          : 'bg-[#1E1916] text-[#B6A898]/40 cursor-not-allowed'
                      }`}
                    >
                      {active
                        ? 'Active Mount'
                        : owned
                        ? `Saddle ${h.name}`
                        : `Purchase · $${h.price}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeKind === 'barber' && (
            <div className="space-y-6">
              <div>
                <div className="font-mono-metrics text-[10px] tracking-[0.22em] uppercase text-[#D4A359] mb-2.5">
                  Beard &amp; Shave Grooming
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {BARBER_BEARDS.map((b) => {
                    const active = hud.appearance.beard === b.id;
                    const canAfford = hud.money >= b.price;
                    return (
                      <div
                        key={b.id}
                        className={`p-4 bg-[#14110F] border flex items-center justify-between gap-3 ${
                          active ? 'border-[#D4A359]' : 'border-[#F3ECE2]/14'
                        }`}
                      >
                        <div>
                          <div className="font-display text-sm tracking-[0.08em] uppercase text-[#F3ECE2]">
                            {b.label}
                          </div>
                          <div className="font-narrative text-xs text-[#B6A898] mt-0.5">
                            {b.desc}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={active || !canAfford}
                          onClick={() => {
                            if (active || !canAfford) return;
                            onApplyBarberStyle?.({ beard: b.id, cost: b.price, label: b.label });
                            setRecentNotice(`Trimmed to ${b.label} (-$${b.price})`);
                          }}
                          className={`px-4 py-2 font-display text-[11px] tracking-[0.14em] uppercase shrink-0 cursor-pointer ${
                            active
                              ? 'bg-[#2A231E] text-[#D4A359] border border-[#D4A359]/40 cursor-default'
                              : canAfford
                              ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2]'
                              : 'bg-[#1E1916] text-[#B6A898]/40 cursor-not-allowed'
                          }`}
                        >
                          {active ? 'Current' : `$${b.price}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="font-mono-metrics text-[10px] tracking-[0.22em] uppercase text-[#D4A359] mb-2.5">
                  Frontier Hats &amp; Millinery
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {BARBER_HATS.map((h) => {
                    const active = hud.appearance.hat === h.id;
                    const canAfford = hud.money >= h.price;
                    return (
                      <div
                        key={h.id}
                        className={`p-4 bg-[#14110F] border flex flex-col justify-between gap-3 ${
                          active ? 'border-[#D4A359]' : 'border-[#F3ECE2]/14'
                        }`}
                      >
                        <div>
                          <div className="font-display text-sm tracking-[0.08em] uppercase text-[#F3ECE2]">
                            {h.label}
                          </div>
                          <div className="font-narrative text-xs text-[#B6A898] mt-1">
                            {h.desc}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={active || !canAfford}
                          onClick={() => {
                            if (active || !canAfford) return;
                            onApplyBarberStyle?.({ hat: h.id, cost: h.price, label: h.label });
                            setRecentNotice(`Equipped ${h.label} (-$${h.price})`);
                          }}
                          className={`w-full py-2 font-display text-[11px] tracking-[0.14em] uppercase cursor-pointer ${
                            active
                              ? 'bg-[#2A231E] text-[#D4A359] border border-[#D4A359]/40 cursor-default'
                              : canAfford
                              ? 'bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2]'
                              : 'bg-[#1E1916] text-[#B6A898]/40 cursor-not-allowed'
                          }`}
                        >
                          {active ? 'Wearing' : `Buy · $${h.price}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-7 py-4 border-t border-[#F3ECE2]/14 bg-[#14110F]">
          <div className="font-mono-metrics text-[11px] text-[#B6A898]">
            Weapons are holstered inside shops · Earn dollars from bounties &amp; exploration
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2 bg-[#1E1916] hover:bg-[#2A231E] text-[#F3ECE2] border border-[#F3ECE2]/20 font-display text-xs tracking-[0.18em] uppercase cursor-pointer"
          >
            [Esc] Leave Shop
          </button>
        </div>
      </div>
    </div>
  );
};
