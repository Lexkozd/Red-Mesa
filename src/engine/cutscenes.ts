import * as THREE from 'three';
import { REGION_SHIFT, groundHeightAt } from './terrain';
import type { CutsceneDefinition, JournalEntry, RegionId, TimeOfDay } from './types';

function pt(x: number, yOff: number, z: number): [number, number, number] {
  return [x, groundHeightAt(x, z) + yOff, z];
}

function rpt(id: RegionId, x: number, yOff: number, z: number): [number, number, number] {
  const [dx, dz] = REGION_SHIFT[id];
  return pt(x + dx, yOff, z + dz);
}

export const JOURNAL_ENTRIES: JournalEntry[] = [
  {
    id: 'j_ch1',
    chapter: 1,
    dateLabel: 'October 14, 1899 · Cinder Ridge',
    title: 'Ashes at Cinder Ridge',
    body: 'Three years riding with Harlan Rook left a ledger of smoke from the border to the iron rails. I buried my old coat under the pines this morning and kept only Cinder, a Schofield, and the names of the folk we wronged. The Ironwood Regulators have picked up my trail—which means whatever amends I mean to make, I make them before winter closes the pass.',
  },
  {
    id: 'j_ch2',
    chapter: 2,
    dateLabel: 'October 15, 1899 · Hollow Creek',
    title: 'The Broken Stagecoach',
    body: 'Found the Morales family stranded past the timber bridge with a shattered axle and four of Harlan’s cast-off riders circling like buzzards. Cinder held steady in the creek spray while the revolver spoke. Elena pressed a brass compass token into my palm and warned me that Cole Mercer is waiting by the saloon in Drybone Gulch with a warrant and an itchy thumb.',
  },
  {
    id: 'j_ch3',
    chapter: 3,
    dateLabel: 'October 16, 1899 · Drybone Gulch',
    title: 'High Noon on Main Street',
    body: 'Cleared the last of the old gang’s debt at the Red Mesa Saloon and stepped out into white dust at twelve sharp. Mercer had a quick hand, faster than most men I have buried, yet pride makes a man telegraph his shoulder half a breath too early. The street stayed quiet after the smoke drifted. Word from the telegraph clerk says Harlan himself is fortifying Redrock Canyon.',
  },
  {
    id: 'j_ch4',
    chapter: 4,
    dateLabel: 'October 17, 1899 · Redrock Canyon',
    title: 'Shadows Under the Arch',
    body: 'Redrock narrows until the sandstone swallows the sky. Harlan’s ambushers lined the boulders above the arch, hoping to box us in where a lesser horse would panic. Cinder never broke stride—we rode straight through the powder haze and broke their line. Above the northern rim, the smoke of Ironwood Depot stains the twilight.',
  },
  {
    id: 'j_ch5',
    chapter: 5,
    dateLabel: 'October 18, 1899 · Ironwood Rail Depot',
    title: 'The Ironwood Reckoning',
    body: 'Met Harlan Rook beside the iron rails where this whole road began. He asked whether a single week of mercy could wash clean a decade of blood. Maybe it cannot—not entirely. Still, the Regulators are broken, the debt is paid, and the valley below wakes without his shadow. Cinder and I have the whole mesa ahead of us, and for the first time in ten years, no one is chasing our dust.',
  },
];

export function buildCutscene(id: string, bondLevel = 1): CutsceneDefinition {
  switch (id) {
    case 'ch1_intro':
      return {
        id,
        chapterNumeral: 'Chapter I',
        title: 'Ashes at Cinder Ridge',
        shots: [
          {
            id: 'c1_1',
            speaker: 'Narrator',
            text: 'Autumn, 1899. High above the red mesas of the territory, a dying campfire marks the last quiet morning Silas Vance will know for a hundred miles.',
            duration: 5.5,
            camStart: rpt('cinder_ridge', -358, 9.5, 310),
            camEnd: rpt('cinder_ridge', -347, 5.2, 302),
            lookStart: rpt('cinder_ridge', -336, 1.8, 286),
            lookEnd: rpt('cinder_ridge', -336, 1.6, 286),
            fov: 46,
            timeOfDay: 'golden',
          },
          {
            id: 'c1_2',
            speaker: 'Silas Vance',
            text: '"Easy, Cinder. Easy, boy. Harlan’s men are already on the river road—if we’re going to square our debts before the Regulators catch up, we ride at first light."',
            duration: 5.5,
            camStart: rpt('cinder_ridge', -330.5, 1.8, 288.2),
            camEnd: rpt('cinder_ridge', -331.8, 2.0, 283.2),
            lookStart: rpt('cinder_ridge', -334.5, 1.5, 285.0),
            lookEnd: rpt('cinder_ridge', -335.5, 1.5, 286.5),
            fov: 42,
            timeOfDay: 'golden',
          },
          {
            id: 'c1_3',
            speaker: 'Narrator',
            text: 'Below the pine ridge, the frontier road winds northeast toward Hollow Creek Crossing. Smoke rises faintly from the valley floor.',
            duration: 5.0,
            camStart: rpt('cinder_ridge', -339, 3.8, 294),
            camEnd: rpt('cinder_ridge', -332, 4.6, 284),
            lookStart: rpt('hollow_creek', -240, 8.0, 200),
            lookEnd: rpt('hollow_creek', -110, 4.0, 120),
            fov: 50,
            timeOfDay: 'golden',
          },
        ],
      };

    case 'ch2_arrival':
      return {
        id,
        chapterNumeral: 'Chapter II',
        title: 'The Broken Stagecoach',
        shots: [
          {
            id: 'c2_1',
            speaker: 'Narrator',
            text: 'Past the timber pilings of Hollow Creek Bridge, an overturned homesteader stagecoach lies stranded in the mud while rogue riders circle the bank.',
            duration: 5.2,
            camStart: rpt('hollow_creek', -122, 6.8, 128),
            camEnd: rpt('hollow_creek', -100, 5.2, 110),
            lookStart: rpt('hollow_creek', -82, 1.8, 95),
            lookEnd: rpt('hollow_creek', -82, 1.8, 95),
            fov: 48,
            timeOfDay: 'golden',
          },
          {
            id: 'c2_2',
            speaker: 'Elena Morales',
            text: '"Stay back! We’ve nothing left to take—the axle snapped on the ford! Someone—please!"',
            duration: 4.8,
            camStart: rpt('hollow_creek', -88, 2.4, 102),
            camEnd: rpt('hollow_creek', -85, 2.2, 99),
            lookStart: rpt('hollow_creek', -82, 1.6, 95),
            lookEnd: rpt('hollow_creek', -76, 1.8, 90),
            fov: 42,
          },
          {
            id: 'c2_3',
            speaker: 'Silas Vance',
            text: '"Keep low behind the coach, ma’am. Hold your nerve, Cinder—draw steel and watch the flank."',
            duration: 4.5,
            camStart: rpt('hollow_creek', -95, 2.1, 109),
            camEnd: rpt('hollow_creek', -91, 2.6, 104),
            lookStart: rpt('hollow_creek', -74, 2.2, 86),
            lookEnd: rpt('hollow_creek', -68, 2.0, 92),
            fov: 44,
          },
        ],
      };

    case 'ch2_complete':
      return {
        id,
        chapterNumeral: 'Chapter II · Complete',
        title: 'Debt of the Creek',
        shots: [
          {
            id: 'c2e_1',
            speaker: 'Elena Morales',
            text: '"You saved our lives, mister. If you’re bound for Drybone Gulch, watch yourself—a bounty hunter named Cole Mercer has been asking every bartender for Silas Vance."',
            duration: 5.5,
            camStart: rpt('hollow_creek', -89, 2.5, 100),
            camEnd: rpt('hollow_creek', -86, 2.2, 97),
            lookStart: rpt('hollow_creek', -83, 1.5, 96),
            lookEnd: rpt('hollow_creek', -83, 1.5, 96),
            fov: 42,
          },
          {
            id: 'c2e_2',
            speaker: 'Silas Vance',
            text: '"Mercer can wait until I’ve settled my ledger in town. Ride safe to the ridge, folks. Come on, Cinder—Drybone Gulch lies northeast."',
            duration: 5.0,
            camStart: rpt('hollow_creek', -90, 3.6, 104),
            camEnd: rpt('hollow_creek', -80, 4.4, 92),
            lookStart: pt(115, 6.0, -35),
            lookEnd: pt(115, 5.0, -35),
            fov: 48,
          },
        ],
      };

    case 'ch3_arrival':
      return {
        id,
        chapterNumeral: 'Chapter III',
        title: 'Debt in Drybone Gulch',
        shots: [
          {
            id: 'c3_1',
            speaker: 'Narrator',
            text: 'Noon heat shimmers over the boardwalks of Drybone Gulch. Shutters click shut along Main Street as a solitary figure steps into the sun outside the Red Mesa Saloon.',
            duration: 5.5,
            camStart: pt(115, 5.2, -5),
            camEnd: pt(115, 3.4, -22),
            lookStart: pt(115, 2.5, -45),
            lookEnd: pt(115, 1.8, -48),
            fov: 46,
            timeOfDay: 'noon',
          },
          {
            id: 'c3_2',
            speaker: 'Cole Mercer',
            text: '"Silas Vance. Five hundred dollars on your name from the rail syndicate, and another two hundred from Harlan Rook just to make sure you never reach Ironwood."',
            duration: 5.4,
            camStart: pt(112.6, 1.9, -43.5),
            camEnd: pt(116.8, 1.7, -45.2),
            lookStart: pt(115, 1.55, -48.5),
            lookEnd: pt(115, 1.55, -48.5),
            fov: 36,
            timeOfDay: 'noon',
          },
          {
            id: 'c3_3',
            speaker: 'Silas Vance',
            text: '"I paid the saloon keeper every coin I owed this town. If you want the rest of my ledger, Mercer, you’ll have to draw for it."',
            duration: 4.8,
            camStart: pt(117.2, 1.25, -31.8),
            camEnd: pt(116.4, 1.25, -33.2),
            lookStart: pt(115, 1.35, -48.5),
            lookEnd: pt(115, 1.45, -48.5),
            fov: 38,
            timeOfDay: 'noon',
          },
        ],
      };

    case 'ch3_complete':
      return {
        id,
        chapterNumeral: 'Chapter III · Complete',
        title: 'Smoke Over Main Street',
        shots: [
          {
            id: 'c3e_1',
            speaker: 'Narrator',
            text: 'Powder smoke drifts past the saloon porch. Cole Mercer’s hat settles quietly in the dry dust of Main Street.',
            duration: 5.0,
            camStart: pt(121, 3.2, -38),
            camEnd: pt(118, 4.4, -46),
            lookStart: pt(115, 1.3, -44),
            lookEnd: pt(115, 1.4, -36),
            fov: 44,
            timeOfDay: 'golden',
          },
          {
            id: 'c3e_2',
            speaker: 'Silas Vance',
            text: '"Mercer’s telegraph slip says Harlan’s Regulators are waiting in Redrock Canyon. Rest a moment at the hitching rail if you need, Cinder—then we ride north."',
            duration: 5.2,
            camStart: pt(112, 3.0, -30),
            camEnd: pt(115, 4.5, -55),
            lookStart: rpt('redrock_canyon', 295, 22, -245),
            lookEnd: rpt('redrock_canyon', 295, 28, -245),
            fov: 48,
            timeOfDay: 'golden',
          },
        ],
      };

    case 'ch4_arrival':
      return {
        id,
        chapterNumeral: 'Chapter IV',
        title: 'Shadows in Redrock',
        shots: [
          {
            id: 'c4_1',
            speaker: 'Narrator',
            text: 'Towering sandstone walls close in around Redrock Pass. Beneath the ancient stone arch, rifle barrels glint behind the boulders.',
            duration: 5.2,
            camStart: rpt('redrock_canyon', 272, 10.5, -220),
            camEnd: rpt('redrock_canyon', 286, 6.2, -234),
            lookStart: rpt('redrock_canyon', 296, 4.5, -248),
            lookEnd: rpt('redrock_canyon', 302, 2.5, -252),
            fov: 48,
            timeOfDay: 'golden',
          },
          {
            id: 'c4_2',
            speaker: 'Regulator Scout',
            text: '"There he is! Box the horse in under the arch—Harlan wants his gunbelt before sundown!"',
            duration: 4.6,
            camStart: rpt('redrock_canyon', 309, 3.8, -239),
            camEnd: rpt('redrock_canyon', 305, 3.2, -243),
            lookStart: rpt('redrock_canyon', 292, 2.0, -244),
            lookEnd: rpt('redrock_canyon', 288, 2.2, -238),
            fov: 42,
          },
          {
            id: 'c4_3',
            speaker: 'Silas Vance',
            text: '"Spur hard, Cinder! Use the momentum and clear the canyon!"',
            duration: 4.0,
            camStart: rpt('redrock_canyon', 283, 2.2, -232),
            camEnd: rpt('redrock_canyon', 287, 2.6, -237),
            lookStart: rpt('redrock_canyon', 300, 2.4, -252),
            lookEnd: rpt('redrock_canyon', 305, 2.2, -256),
            fov: 46,
          },
        ],
      };

    case 'ch5_arrival':
      return {
        id,
        chapterNumeral: 'Chapter V',
        title: 'The Ironwood Reckoning',
        shots: [
          {
            id: 'c5_1',
            speaker: 'Narrator',
            text: 'Twilight bleeds copper across the canyon rim. At the end of the iron rails, Harlan Rook stands beneath the telegraph wires with the last of the Regulators.',
            duration: 5.8,
            camStart: rpt('ironwood_depot', 392, 9.5, -396),
            camEnd: rpt('ironwood_depot', 412, 5.2, -412),
            lookStart: rpt('ironwood_depot', 424, 2.2, -424),
            lookEnd: rpt('ironwood_depot', 424, 2.0, -424),
            fov: 48,
            timeOfDay: 'twilight',
          },
          {
            id: 'c5_2',
            speaker: 'Harlan Rook',
            text: '"You rode all the way up from Cinder Ridge just to play saint, Silas? Men like us don’t get washed clean—we just run out of road."',
            duration: 5.5,
            camStart: rpt('ironwood_depot', 420, 2.2, -418),
            camEnd: rpt('ironwood_depot', 426, 2.0, -420),
            lookStart: rpt('ironwood_depot', 424, 1.8, -425),
            lookEnd: rpt('ironwood_depot', 424, 1.8, -425),
            fov: 38,
            timeOfDay: 'twilight',
          },
          {
            id: 'c5_3',
            speaker: 'Silas Vance',
            text: '"Then let’s end the road right here, Harlan. For every family in this valley."',
            duration: 4.6,
            camStart: rpt('ironwood_depot', 406, 2.4, -408),
            camEnd: rpt('ironwood_depot', 410, 2.6, -411),
            lookStart: rpt('ironwood_depot', 424, 1.8, -425),
            lookEnd: rpt('ironwood_depot', 424, 1.8, -425),
            fov: 42,
            timeOfDay: 'twilight',
          },
        ],
      };

    case 'ch5_epilogue': {
      const bondLine =
        bondLevel >= 4
          ? 'Beside him, Cinder lowers his blaze-marked head—soulbound through storm, canyon fire, and every dusty mile between.'
          : bondLevel >= 2
          ? 'Beside him, Cinder stamps the rim rock calmly—a steadfast partner earned through patience and care on the long trail.'
          : 'Beside him, Cinder stands silhouetted against the first light of dawn, ready for quieter trails ahead.';
      return {
        id,
        chapterNumeral: 'Epilogue',
        title: 'Dust & Redemption',
        shots: [
          {
            id: 'ep_1',
            speaker: 'Narrator',
            text: 'The last echoes of gunfire fade into the red canyon below. Along the Ironwood trestle, the wind shifts from cold iron to warm morning pine.',
            duration: 5.8,
            camStart: rpt('ironwood_depot', 434, 8.2, -432),
            camEnd: rpt('ironwood_depot', 420, 6.0, -415),
            lookStart: rpt('redrock_canyon', 350, 14.0, -340),
            lookEnd: rpt('redrock_canyon', 260, 18.0, -240),
            fov: 50,
            timeOfDay: 'dawn',
          },
          {
            id: 'ep_2',
            speaker: 'Narrator',
            text: bondLine,
            duration: 5.6,
            camStart: rpt('ironwood_depot', 415, 2.4, -416),
            camEnd: rpt('ironwood_depot', 419, 2.2, -410),
            lookStart: rpt('ironwood_depot', 414, 1.6, -419),
            lookEnd: rpt('ironwood_depot', 414, 1.6, -419),
            fov: 42,
            timeOfDay: 'dawn',
          },
          {
            id: 'ep_3',
            speaker: 'Silas Vance',
            text: '"No more running, boy. The whole Red Mesa frontier is ours to ride in peace."',
            duration: 5.2,
            camStart: rpt('ironwood_depot', 424, 4.8, -425),
            camEnd: rpt('ironwood_depot', 406, 9.2, -402),
            lookStart: pt(115, 10, -35),
            lookEnd: rpt('hollow_creek', -110, 6, 120),
            fov: 52,
            timeOfDay: 'golden',
          },
        ],
      };
    }

    default:
      return buildCutscene('ch1_intro', bondLevel);
  }
}

export class CutsceneDirector {
  active = false;
  current: CutsceneDefinition | null = null;
  shotIndex = 0;
  shotElapsed = 0;
  private onComplete: (() => void) | null = null;
  private tmpPos = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();

  start(
    def: CutsceneDefinition,
    onComplete: () => void,
    onTimeChange?: (tod: TimeOfDay) => void
  ) {
    this.active = true;
    this.current = def;
    this.shotIndex = 0;
    this.shotElapsed = 0;
    this.onComplete = onComplete;
    const first = def.shots[0];
    if (first?.timeOfDay && onTimeChange) {
      onTimeChange(first.timeOfDay);
    }
  }

  advance(onTimeChange?: (tod: TimeOfDay) => void) {
    if (!this.active || !this.current) return;
    if (this.shotIndex < this.current.shots.length - 1) {
      this.shotIndex += 1;
      this.shotElapsed = 0;
      const s = this.current.shots[this.shotIndex];
      if (s?.timeOfDay && onTimeChange) onTimeChange(s.timeOfDay);
    } else {
      this.finish();
    }
  }

  skip() {
    if (!this.active) return;
    this.finish();
  }

  private finish() {
    this.active = false;
    this.current = null;
    const cb = this.onComplete;
    this.onComplete = null;
    cb?.();
  }

  update(dt: number, camera: THREE.PerspectiveCamera, onTimeChange?: (tod: TimeOfDay) => void) {
    if (!this.active || !this.current) return;
    const shot = this.current.shots[this.shotIndex];
    if (!shot) {
      this.finish();
      return;
    }

    this.shotElapsed += dt;
    const t = Math.min(1, this.shotElapsed / Math.max(0.5, shot.duration));
    // Smooth cinematic ease-in-out
    const eased = t * t * (3 - 2 * t);

    this.tmpPos.set(
      THREE.MathUtils.lerp(shot.camStart[0], shot.camEnd[0], eased),
      THREE.MathUtils.lerp(shot.camStart[1], shot.camEnd[1], eased),
      THREE.MathUtils.lerp(shot.camStart[2], shot.camEnd[2], eased)
    );
    this.tmpLook.set(
      THREE.MathUtils.lerp(shot.lookStart[0], shot.lookEnd[0], eased),
      THREE.MathUtils.lerp(shot.lookStart[1], shot.lookEnd[1], eased),
      THREE.MathUtils.lerp(shot.lookStart[2], shot.lookEnd[2], eased)
    );

    camera.position.copy(this.tmpPos);
    camera.lookAt(this.tmpLook);
    const targetFov = shot.fov ?? 46;
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 4));
      camera.updateProjectionMatrix();
    }

    // Gentle auto-advance after reading beat + 1.4s cushion (player can also Space/Click anytime)
    if (this.shotElapsed >= shot.duration + 1.4) {
      this.advance(onTimeChange);
    }
  }

  getHudView() {
    if (!this.active || !this.current) return null;
    const shot = this.current.shots[this.shotIndex];
    if (!shot) return null;
    return {
      active: true,
      chapterNumeral: this.current.chapterNumeral,
      title: this.current.title,
      speaker: shot.speaker,
      text: shot.text,
      shotIndex: this.shotIndex,
      shotCount: this.current.shots.length,
    };
  }
}
