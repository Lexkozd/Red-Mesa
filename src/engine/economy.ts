export type WeaponId = 'schofield' | 'volcanic' | 'winchester' | 'coach_shotgun';

export type HorseBreedId = 'cinder_bay' | 'ghost_arabian' | 'obsidian_war' | 'sunburst_palomino';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  subtitle: string;
  price: number;
  maxAmmo: number;
  damageBody: number;
  damageHead: number;
  fireRateSec: number;
  reloadSec: number;
  range: number;
  pellets: number;
  spread: number;
}

export interface HorseBreedDef {
  id: HorseBreedId;
  name: string;
  breed: string;
  description: string;
  price: number;
  coatHex: string;
  pointHex: string;
  maneHex: string;
  speedMult: number;
  staminaEff: number;
  turnMult: number;
}

export const TRAIN_TICKET_PRICE = 15;

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  schofield: {
    id: 'schofield',
    name: 'Schofield .45',
    subtitle: 'Classic Top-Break Revolver',
    price: 0,
    maxAmmo: 6,
    damageBody: 54,
    damageHead: 115,
    fireRateSec: 0.28,
    reloadSec: 1.3,
    range: 105,
    pellets: 1,
    spread: 0,
  },
  volcanic: {
    id: 'volcanic',
    name: 'Volcanic Pistol',
    subtitle: 'Heavy Brass-Frame Repeater Pistol',
    price: 95,
    maxAmmo: 8,
    damageBody: 66,
    damageHead: 135,
    fireRateSec: 0.34,
    reloadSec: 1.45,
    range: 115,
    pellets: 1,
    spread: 0,
  },
  coach_shotgun: {
    id: 'coach_shotgun',
    name: 'Coach Shotgun',
    subtitle: 'Double-Barrel 12-Gauge Buckshot',
    price: 135,
    maxAmmo: 2,
    damageBody: 115,
    damageHead: 185,
    fireRateSec: 0.38,
    reloadSec: 1.55,
    range: 52,
    pellets: 5,
    spread: 0.045,
  },
  winchester: {
    id: 'winchester',
    name: 'Winchester 1873',
    subtitle: 'Lever-Action Frontier Repeater',
    price: 165,
    maxAmmo: 12,
    damageBody: 72,
    damageHead: 155,
    fireRateSec: 0.36,
    reloadSec: 1.75,
    range: 170,
    pellets: 1,
    spread: 0,
  },
};

export const WEAPON_LIST: WeaponDef[] = [
  WEAPONS.schofield,
  WEAPONS.volcanic,
  WEAPONS.coach_shotgun,
  WEAPONS.winchester,
];

export const HORSE_BREEDS: Record<HorseBreedId, HorseBreedDef> = {
  cinder_bay: {
    id: 'cinder_bay',
    name: 'Cinder',
    breed: 'Mahogany Bay Mustang',
    description: 'Silas’s loyal frontier mustang. Balanced speed, sure-footed in canyons.',
    price: 0,
    coatHex: '#7d3a1e',
    pointHex: '#23130b',
    maneHex: '#17110d',
    speedMult: 1.0,
    staminaEff: 1.0,
    turnMult: 1.0,
  },
  sunburst_palomino: {
    id: 'sunburst_palomino',
    name: 'Sunburst',
    breed: 'Golden Palomino Trotter',
    description: 'Golden-cream coat with ivory mane. Superior endurance across steep ridges.',
    price: 120,
    coatHex: '#d2a25a',
    pointHex: '#9e753c',
    maneHex: '#ede3cf',
    speedMult: 1.08,
    staminaEff: 0.78,
    turnMult: 1.05,
  },
  obsidian_war: {
    id: 'obsidian_war',
    name: 'Obsidian',
    breed: 'Midnight War Stallion',
    description: 'Jet-black powerhouse bred for gunsmoke. Fearless calm and massive stamina.',
    price: 150,
    coatHex: '#201e1e',
    pointHex: '#100f0f',
    maneHex: '#0b0a0a',
    speedMult: 1.06,
    staminaEff: 0.68,
    turnMult: 0.96,
  },
  ghost_arabian: {
    id: 'ghost_arabian',
    name: 'Ghost',
    breed: 'White Desert Arabian',
    description: 'Lightning-fast pure white thoroughbred. Fastest gallop and sharpest turns.',
    price: 180,
    coatHex: '#e6e1d8',
    pointHex: '#b5aea2',
    maneHex: '#f5f1ea',
    speedMult: 1.24,
    staminaEff: 0.85,
    turnMult: 1.22,
  },
};

export const HORSE_BREED_LIST: HorseBreedDef[] = [
  HORSE_BREEDS.cinder_bay,
  HORSE_BREEDS.sunburst_palomino,
  HORSE_BREEDS.obsidian_war,
  HORSE_BREEDS.ghost_arabian,
];
