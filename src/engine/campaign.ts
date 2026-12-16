import type { EnemySpawnConfig } from './combat';
import { REGION_SHIFT } from './terrain';
import type { RegionId, WaypointTarget } from './types';

const sh = (id: RegionId, x: number, z: number): { x: number; z: number } => ({
  x: x + REGION_SHIFT[id][0],
  z: z + REGION_SHIFT[id][1],
});

export interface ChapterMeta {
  chapter: number;
  numeral: string;
  title: string;
  regionId: RegionId;
  journalId?: string;
}

export const CHAPTERS: Record<number, ChapterMeta> = {
  1: {
    chapter: 1,
    numeral: 'Chapter I',
    title: 'Ashes at Cinder Ridge',
    regionId: 'cinder_ridge',
    journalId: 'j_ch1',
  },
  2: {
    chapter: 2,
    numeral: 'Chapter II',
    title: 'The Broken Stagecoach',
    regionId: 'hollow_creek',
    journalId: 'j_ch2',
  },
  3: {
    chapter: 3,
    numeral: 'Chapter III',
    title: 'Debt in Drybone Gulch',
    regionId: 'drybone_gulch',
    journalId: 'j_ch3',
  },
  4: {
    chapter: 4,
    numeral: 'Chapter IV',
    title: 'Shadows in Redrock',
    regionId: 'redrock_canyon',
    journalId: 'j_ch4',
  },
  5: {
    chapter: 5,
    numeral: 'Chapter V',
    title: 'The Ironwood Reckoning',
    regionId: 'ironwood_depot',
    journalId: 'j_ch5',
  },
  6: {
    chapter: 6,
    numeral: 'Epilogue',
    title: 'Open Frontier Free Roam',
    regionId: 'ironwood_depot',
  },
};

export function getObjectiveForState(
  chapter: number,
  missionStage: number
): { text: string; target: WaypointTarget | null } {
  switch (chapter) {
    case 1:
      if (missionStage === 0) {
        return {
          text: 'Tend Cinder (B/F/G) and ride northeast along the trail to Hollow Creek Crossing',
          target: { ...sh('hollow_creek', -110, 120), label: 'Hollow Creek Crossing', kind: 'mission' },
        };
      }
      return {
        text: 'Ride along the frontier trail to Hollow Creek Crossing',
        target: { ...sh('hollow_creek', -110, 120), label: 'Hollow Creek Crossing', kind: 'mission' },
      };

    case 2:
      if (missionStage === 0) {
        return {
          text: 'Defend the Morales stagecoach — eliminate the rogue gang riders (Aim RMB/Q · Dead Eye X)',
          target: { ...sh('hollow_creek', -82, 95), label: 'Stranded Stagecoach', kind: 'mission' },
        };
      }
      return {
        text: 'Ride northeast to Drybone Gulch to settle Silas’s ledger debt',
        target: { x: 115, z: -35, label: 'Drybone Gulch', kind: 'mission' },
      };

    case 3:
      if (missionStage === 0) {
        return {
          text: 'Step onto Drybone Gulch Main Street to face Cole Mercer',
          target: { x: 115, z: -34, label: 'Red Mesa Saloon', kind: 'mission' },
        };
      }
      if (missionStage === 1) {
        return {
          text: 'Survive the High-Noon Duel against bounty hunter Cole Mercer',
          target: { x: 115, z: -48, label: 'Cole Mercer', kind: 'mission' },
        };
      }
      return {
        text: 'Ride north through Redrock Canyon toward Harlan Rook’s trail',
        target: { ...sh('redrock_canyon', 295, -245), label: 'Redrock Canyon', kind: 'mission' },
      };

    case 4:
      if (missionStage === 0) {
        return {
          text: 'Break through the Regulator ambush in Redrock Canyon',
          target: { ...sh('redrock_canyon', 295, -248), label: 'Redrock Ambush', kind: 'mission' },
        };
      }
      return {
        text: 'Ascend to Ironwood Rail Depot for the final reckoning with Harlan Rook',
        target: { ...sh('ironwood_depot', 420, -420), label: 'Ironwood Rail Depot', kind: 'mission' },
      };

    case 5:
      if (missionStage === 0) {
        return {
          text: 'Confront Harlan Rook and the Ironwood Regulators at the Rail Depot',
          target: { ...sh('ironwood_depot', 422, -424), label: 'Harlan Rook', kind: 'mission' },
        };
      }
      return {
        text: 'Defeat Harlan Rook and his remaining lieutenants',
        target: { ...sh('ironwood_depot', 424, -425), label: 'Harlan Rook', kind: 'mission' },
      };

    default:
      return {
        text: 'Red Mesa Territory is at peace — ride freely, bond with Cinder, or place a custom map waypoint (M)',
        target: null,
      };
  }
}

export const CHAPTER_ENEMIES: Record<number, EnemySpawnConfig[]> = {
  2: [
    {
      id: 'ch2_raider_1',
      name: 'Rogue Rider',
      ...sh('hollow_creek', -73, 88),
      maxHp: 90,
      mountedVisual: true,
      coatColor: '#5c3c28',
    },
    {
      id: 'ch2_raider_2',
      name: 'Rogue Rider',
      ...sh('hollow_creek', -69, 102),
      maxHp: 90,
      mountedVisual: true,
      coatColor: '#48342a',
    },
    {
      id: 'ch2_raider_3',
      name: 'Creek Outlaw',
      ...sh('hollow_creek', -79, 82),
      maxHp: 85,
      coatColor: '#5e4434',
    },
    {
      id: 'ch2_raider_4',
      name: 'Creek Outlaw',
      ...sh('hollow_creek', -88, 84),
      maxHp: 85,
      coatColor: '#3f3028',
    },
  ],
  3: [
    {
      id: 'boss_cole_mercer',
      name: 'Cole Mercer',
      x: 115,
      z: -48.5,
      maxHp: 110,
      boss: true,
      duelist: true,
      coatColor: '#8d7a62',
      hatColor: '#261e18',
      bandanaColor: '#c84b31',
    },
  ],
  4: [
    {
      id: 'ch4_ambush_1',
      name: 'Redrock Enforcer',
      ...sh('redrock_canyon', 284, -251),
      maxHp: 95,
      coatColor: '#4d2f24',
    },
    {
      id: 'ch4_ambush_2',
      name: 'Redrock Enforcer',
      ...sh('redrock_canyon', 306, -237),
      maxHp: 95,
      coatColor: '#3d2c26',
    },
    {
      id: 'ch4_ambush_3',
      name: 'Regulator Rider',
      ...sh('redrock_canyon', 302, -259),
      maxHp: 105,
      mountedVisual: true,
      coatColor: '#3a241d',
    },
    {
      id: 'ch4_ambush_4',
      name: 'Regulator Sharpshooter',
      ...sh('redrock_canyon', 294, -264),
      maxHp: 90,
      coatColor: '#543b2e',
    },
    {
      id: 'ch4_ambush_5',
      name: 'Regulator Rider',
      ...sh('redrock_canyon', 312, -251),
      maxHp: 100,
      mountedVisual: true,
      coatColor: '#473026',
    },
  ],
  5: [
    {
      id: 'boss_harlan_rook',
      name: 'Harlan Rook',
      ...sh('ironwood_depot', 424, -425),
      maxHp: 195,
      boss: true,
      coatColor: '#1b1716',
      hatColor: '#120f0e',
      bandanaColor: '#c84b31',
    },
    {
      id: 'ch5_reg_1',
      name: 'Ironwood Lieutenant',
      ...sh('ironwood_depot', 416, -429),
      maxHp: 105,
      coatColor: '#3b2b24',
    },
    {
      id: 'ch5_reg_2',
      name: 'Ironwood Lieutenant',
      ...sh('ironwood_depot', 431, -421),
      maxHp: 105,
      coatColor: '#3b2b24',
    },
    {
      id: 'ch5_reg_3',
      name: 'Regulator Rifleman',
      ...sh('ironwood_depot', 420, -416),
      maxHp: 95,
      coatColor: '#4a3529',
    },
    {
      id: 'ch5_reg_4',
      name: 'Regulator Rifleman',
      ...sh('ironwood_depot', 434, -428),
      maxHp: 95,
      coatColor: '#4a3529',
    },
  ],
};
