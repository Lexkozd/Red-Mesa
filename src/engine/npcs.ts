import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  createLatheProfile,
  createPinchedStetsonHat,
  createSculptedHumanHead,
  createSculptedTorso,
  createSculptedWesternBoot,
} from './highPolySculpt';
import { ColliderRegistry, REGION_SHIFT, groundHeightAt, waterDepthAt } from './terrain';
import { getShopZoneAt, type IndoorZone } from './interiors';
import type { StationBenchSeat, StationPlatformZone, StoppedTrainDoorSpot } from './train';
import type {
  ActiveDialogueView,
  BarberAppearance,
  CrowdNpcSaveEntry,
  DesignatedShopKind,
  DialogueOptionView,
  DynamicNpcInteractionFile,
  HeroNpcSaveEntry,
  NpcCaptionLine,
  NpcRadarDot,
  NpcWorldSaveSnapshot,
  SideQuestState,
  TimeOfDay,
  WeatherType,
} from './types';

export interface NpcWorldContext {
  dayTimeHours: number;
  weather: WeatherType;
  gunshotPos?: { x: number; z: number; age: number } | null;
  wagonPositions?: readonly { x: number; z: number }[];
}

export interface NpcShotResult {
  hitPoint: THREE.Vector3;
  isHeadshot: boolean;
  killed: boolean;
  wasAlreadyDead: boolean;
  npcName: string;
  roleLabel: string;
  isHero: boolean;
}

export type NpcRole =
  | 'barkeep'
  | 'innkeeper'
  | 'barber'
  | 'dealer'
  | 'pianist'
  | 'townsfolk'
  | 'sheriff'
  | 'conductor';

export type NpcPersonality = 'friendly' | 'gruff' | 'nervous' | 'cheerful' | 'stoic' | 'rowdy';

export type NpcVoiceLineId = 'ask_gun_store';

export interface NpcPunchResult {
  hit: boolean;
  hitPos: THREE.Vector3;
  knockedOut: boolean;
  invincibleHit: boolean;
  npcName: string;
}

export interface NpcDirectInteractionResult {
  speaker: string;
  replyText: string;
  audioUrl?: string;
  captions?: NpcCaptionLine[];
  openShop?: { shopKind: DesignatedShopKind; shopName: string };
  buyTicketPrice?: number;
  waypoint?: { x: number; z: number; label: string };
  startQuest?: SideQuestState;
  openPoker?: boolean;
}

export interface ParsedNpcTranscriptSection {
  title: string;
  normalizedKey: string;
  lines: NpcCaptionLine[];
}

export interface NpcDialogueEffect {
  kind:
    | 'heal_drink'
    | 'rest_inn'
    | 'waypoint'
    | 'bond_tip'
    | 'buy_ticket'
    | 'open_shop'
    | 'open_cards'
    | 'barber_style'
    | 'close';
  shopTab?: 'weapons' | 'horses' | 'tickets';
  shopKind?: DesignatedShopKind;
  shopName?: string;
  ticketPrice?: number;
  voiceLine?: NpcVoiceLineId;
  barberAppearance?: Partial<BarberAppearance>;
  timeOfDay?: TimeOfDay;
  waypoint?: { x: number; z: number; label: string };
  replyText?: string;
}

interface NpcDefinition {
  id: string;
  name: string;
  roleLabel: string;
  role: NpcRole;
  personality?: NpcPersonality;
  x: number;
  z: number;
  heading: number;
  worldCoords?: boolean;
  fixedY?: number;
  indoorFloorBoost?: number;
  patrolPoints?: [number, number][];
  shopKind?: DesignatedShopKind;
  shopName?: string;
  shopCenterX?: number;
  shopCenterZ?: number;
  coatColor: string;
  shirtColor: string;
  hatColor?: string | null;
  greeting: string;
  rumor: string;
  rumorWaypoint?: { x: number; z: number; label: string };
}

interface NpcActor {
  def: NpcDefinition;
  group: THREE.Group;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  position: THREE.Vector3;
  heading: number;
  homeX: number;
  homeZ: number;
  homeHeading: number;
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  spawnHeading: number;
  maxHp: number;
  headYaw: number;
  headPitch: number;
  idleActionTimer: number;
  idleActionKind: number;
  patrolIndex: number;
  waitTimer: number;
  walkPhase: number;
  hp: number;
  alive: boolean;
  fallProgress: number;
  fallYaw: number;
  twitchTimer: number;
  fleeTimer: number;
  fleeDirX: number;
  fleeDirZ: number;
  alertTimer: number;
  alertTargetX: number;
  alertTargetZ: number;
  interactTimer: number;
  personality: NpcPersonality;
}

type CrowdAiState =
  | 'stroll'
  | 'patrol'
  | 'converse'
  | 'mingle'
  | 'visit_venue'
  | 'shelter'
  | 'station_sit'
  | 'station_wait'
  | 'station_stroll'
  | 'station_board'
  | 'station_aboard'
  | 'flee'
  | 'dead';

type VenueKind = 'saloon' | 'inn' | 'shop' | 'work';
type HubKind = 'saloon_porch' | 'plaza' | 'work' | 'market' | 'lantern';

interface TownVenue {
  name: string;
  kind: VenueKind;
  doorX: number;
  doorZ: number;
  insideX: number;
  insideZ: number;
  indoor: boolean;
}

interface TownHub {
  x: number;
  z: number;
  label: string;
  kind: HubKind;
}

interface TownDistrict {
  name: string;
  count: number;
  // Safe open street / plaza bounding boxes where NPCs stroll & socialize
  streets: [number, number, number, number][]; // [minX, maxX, minZ, maxZ]
  mingleHubs: TownHub[];
  shelters: [number, number, string, number][]; // [x, z, label, outwardHeading] covered porches / overhangs
  patrolLoops: [number, number][][]; // Multi-waypoint boardwalk/street/work loops
  venues: TownVenue[];
  palette: string[];
}

interface CrowdCitizen {
  id: string;
  name: string;
  townIndex: number;
  townName: string;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  headYawOffset: number;
  baseSpeed: number;
  speed: number;
  state: CrowdAiState;
  stateTimer: number;
  pauseTimer: number;
  stuckTimer: number;
  walkPhase: number;
  gesturePhase: number;
  partnerIdx: number; // -1 if none
  patrolLoopIdx: number; // -1 if not following a multi-point loop
  patrolWpIdx: number;
  patrolDir: 1 | -1;
  mingleCenterX: number;
  mingleCenterZ: number;
  shelterHeading: number;
  venueStage: number; // 0 = heading to door, 1 = walking inside, 2 = hanging out inside, 3 = exiting door
  activeVenue: TownVenue | null;
  indoorBoost: number;
  fleeDirX: number;
  fleeDirZ: number;
  hp: number;
  alive: boolean;
  fallProgress: number;
  fallYaw: number;
  twitchTimer: number;
  coatColor: THREE.Color;
  line: string;
  // Station passenger metadata (for rail depot crowds that sit on benches, wait & board/disembark trains!)
  stationZoneIdx: number; // -1 for town residents, >= 0 for rail station passengers
  destStationZoneIdx: number; // destination station index while riding aboard a train
  platformSide: -1 | 1;
  benchSeat: StationBenchSeat | null;
  benchIdx: number;
  boardTrainId: string | null;
  stationFleeOffRamp: boolean;
  stationFleeSign: -1 | 1;
  fleeShotX: number;
  fleeShotZ: number;
  interactTimer: number;
  wasVirtual: boolean;
  personality: NpcPersonality;
  hatStyle: 0 | 1 | 2; // 0 = Pinched Stetson, 1 = Wide Flat-Brim Gambler, 2 = Frontier Bowler
  // Initial spawn defaults for clean resetAllNpcs() & save-state restoration
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  spawnHeading: number;
  spawnTx: number;
  spawnTz: number;
  spawnState: CrowdAiState;
  spawnIndoorBoost: number;
  spawnVenueStage: number;
  spawnActiveVenue: TownVenue | null;
  spawnStationZoneIdx: number;
  spawnPlatformSide: -1 | 1;
  spawnBenchSeat: StationBenchSeat | null;
  spawnBenchIdx: number;
  maxHp: number;
}

// Twin-track railway guard corridors near every settlement & station ([ax, az, bx, bz, clearanceMeters])
// Matches RAILWAY_WAYPOINTS in train.ts so roaming & fleeing NPCs NEVER step onto live railway tracks!
const RAIL_GUARD_SEGMENTS: readonly [number, number, number, number, number][] = [
  [248, 175, 248, -245, 13.5],       // Drybone Gulch Station corridor
  [1730, -1420, 1310, -1420, 13.5],  // Ironwood Rail Depot corridor
  [-850, -1010, -1270, -1010, 13.5], // Copper Wells Lumberyard corridor
  [890, 1170, 1310, 1170, 13.5],     // Silver Spur Station corridor
];

function wrapAngleDelta(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function turnHeadingToward(current: number, target: number, rate: number, dt: number): number {
  const diff = wrapAngleDelta(target, current);
  const alpha = Math.min(1, rate * dt);
  return current + diff * alpha;
}

function distToSegmentSq(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = lenSq > 0 ? ((x - ax) * dx + (z - az) * dz) / lenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const ex = x - (ax + dx * t);
  const ez = z - (az + dz * t);
  return ex * ex + ez * ez;
}

const HERO_NPCS: NpcDefinition[] = [
  // ================= DRYBONE GULCH =================
  {
    id: 'npc_amos',
    name: 'Amos Grady',
    roleLabel: 'Saloon Barkeep · Red Mesa Saloon',
    role: 'barkeep',
    x: 94.8,
    z: -29.2,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#2c221d',
    shirtColor: '#e4dac8',
    hatColor: null,
    greeting:
      'Step up to the mahogany, Silas. Fingers is playing ragtime on the upright and the card table’s hot—what’ll it be?',
    rumor:
      'Folks say there’s a golden stash tucked behind the Territory Bank and another beneath the Drybone Water Tower.',
    rumorWaypoint: { x: -240, z: -155, label: 'Copper Wells' },
  },
  {
    id: 'npc_fingers',
    name: 'Fingers Callahan',
    roleLabel: 'Ragtime Pianist · Red Mesa Saloon',
    role: 'pianist',
    x: 96.8,
    z: -36.3,
    heading: 0,
    indoorFloorBoost: 0.2,
    coatColor: '#2b2530',
    shirtColor: '#f0e7d6',
    hatColor: '#1b1715',
    greeting:
      'Keep your spurs tapping, partner! Nothing keeps a frontier saloon lively like honky-tonk keys and a full card table!',
    rumor:
      'If you’re feeling lucky, pull up a chair with Clara at the felt poker table right behind me.',
  },
  {
    id: 'npc_clara',
    name: 'Clara Boone',
    roleLabel: 'Card Dealer · Red Mesa Saloon',
    role: 'dealer',
    x: 99.1,
    z: -34.0,
    heading: -0.6,
    indoorFloorBoost: 0.2,
    coatColor: '#7a2b25',
    shirtColor: '#e5d4be',
    hatColor: null,
    greeting:
      'Cards are freshly shuffled, Silas Vance. Care to sit down for Frontier Blackjack and win some spending dollars?',
    rumor:
      'Down southeast in Silver Spur, El Sol Cantina runs a high-spirited card hall too.',
    rumorWaypoint: { x: 245, z: 215, label: 'Silver Spur' },
  },
  {
    id: 'npc_barnaby',
    name: 'Barnaby Sharp',
    roleLabel: 'Town Groomer · Drybone Gulch',
    role: 'townsfolk',
    x: 98.5,
    z: -10.8,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#ece4d5',
    shirtColor: '#ffffff',
    hatColor: null,
    greeting:
      'Good day, Silas! My razor’s retired for the season—head down to Don Carlos at Silver Spur Barber & Bathhouse for a full trim and hat fitting!',
    rumor:
      'Drybone’s two official trading posts are Harlan’s Drybone Gunsmith on the south end and Drybone General Store up Main Street.',
  },
  {
    id: 'npc_martha',
    name: 'Martha Holloway',
    roleLabel: 'Innkeeper · Dusty Trails Inn',
    role: 'innkeeper',
    x: 134.8,
    z: -33.2,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#4c5749',
    shirtColor: '#ede2d0',
    hatColor: null,
    greeting:
      'Welcome into Dusty Trails Inn, traveler. Warm hearth, clean linen, and oats for your horse. Care to rest till dawn or golden hour?',
    rumor:
      'The express locomotive halts right at Drybone Gulch Station east of town for fourteen seconds every loop.',
  },
  {
    id: 'npc_wyatt',
    name: 'Marshal Wyatt Hale',
    roleLabel: 'Territory Marshal · Drybone Gulch',
    role: 'sheriff',
    x: 108.5,
    z: -48,
    heading: -Math.PI / 2,
    patrolPoints: [
      [108.5, -48],
      [108.5, -24],
      [116.0, -24],
      [116.0, -56],
    ],
    coatColor: '#302c28',
    shirtColor: '#c8bfb0',
    hatColor: '#211914',
    greeting:
      'Drybone’s grown into a real boomtown, Vance. Keep the iron holstered on Main Street and we’ll get along fine.',
    rumor:
      'There are twelve frontier gold relics scattered between Cinder Ridge and Ironwood Depot if you aim for 100% exploration.',
    rumorWaypoint: { x: 420, z: -420, label: 'Ironwood Rail Depot' },
  },
  {
    id: 'npc_jed',
    name: 'Jedediah Crow',
    roleLabel: 'Horse Hand · Drybone Gulch',
    role: 'townsfolk',
    x: 123.5,
    z: -14,
    heading: Math.PI / 2,
    patrolPoints: [
      [123.5, -14],
      [121.5, -26],
      [123.5, -6],
    ],
    coatColor: '#6b4d36',
    shirtColor: '#b9a68b',
    hatColor: '#4a3525',
    greeting:
      'Fine gelding you’ve got there, Vance! If you’re looking to buy fresh bloodstock, visit the Livery Stables in Copper Wells or Ironwood Town.',
    rumor:
      'Try riding along the trail toward Copper Wells Livery Stable—Caleb Bridger keeps the finest horses in the pines.',
    rumorWaypoint: { x: -240, z: -155, label: 'Copper Wells' },
  },
  // Designated Drybone Gulch Shops (2 of 2)
  {
    id: 'npc_shop_drybone_gunsmith',
    name: 'Harlan Colt',
    roleLabel: 'Gunsmith · Drybone Gunsmith',
    role: 'townsfolk',
    worldCoords: true,
    x: 96.25,
    z: 6,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    shopKind: 'gunsmith',
    shopName: 'Drybone Gunsmith',
    shopCenterX: 99,
    shopCenterZ: 6,
    coatColor: '#332822',
    shirtColor: '#d9cbb5',
    hatColor: '#231914',
    greeting:
      'Step up to the counter, Silas—holster your iron indoors, and let’s inspect the finest Schofields, Winchesters, and Coach Shotguns in Drybone.',
    rumor:
      'The Drybone General Store up Main Street carries tonics and trail supplies if you’re stocking up for a long ride.',
  },
  {
    id: 'npc_shop_drybone_general',
    name: 'Ezekiel Boone',
    roleLabel: 'Merchant · Drybone General Store',
    role: 'townsfolk',
    worldCoords: true,
    x: 134.75,
    z: -55,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    shopKind: 'general',
    shopName: 'Drybone General Store',
    shopCenterX: 132,
    shopCenterZ: -55,
    coatColor: '#4d4132',
    shirtColor: '#efe6d5',
    hatColor: null,
    greeting:
      'Welcome into Drybone General Store! Fresh provisions, miracle tonics, and Dead Eye elixirs—everything a rider needs on the mesa.',
    rumor:
      'Catch the Station Conductor over on Drybone Gulch Station platform if you need a $12 train ticket.',
  },

  // ================= COPPER WELLS =================
  {
    id: 'npc_gus',
    name: 'Gus O’Malley',
    roleLabel: 'Tavern Keeper · Copperhead Tavern',
    role: 'barkeep',
    x: -258.5,
    z: -152.2,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#3a2b22',
    shirtColor: '#dfd3be',
    hatColor: null,
    greeting:
      'Come in out of the alpine wind! Miners pack Copperhead Tavern every night for rye whiskey, piano tunes, and cards.',
    rumor:
      'Check around the dual mine headframes and sawmill log stacks—prospectors drop shiny copper specimens out there.',
  },
  {
    id: 'npc_ruby',
    name: 'Ruby Mae',
    roleLabel: 'Saloon Pianist · Copperhead Tavern',
    role: 'pianist',
    x: -257.6,
    z: -158.8,
    heading: 0,
    indoorFloorBoost: 0.2,
    coatColor: '#3f5a63',
    shirtColor: '#f3e8d4',
    hatColor: null,
    greeting:
      'Nothing warms up cold mining fingers faster than a brisk ragtime melody! Pull up to the card table if you want a game.',
    rumor:
      'Pine Ridge Inn right next door has the warmest hearth in the northwest pines.',
  },
  {
    id: 'npc_doc_cards',
    name: 'Doc Hollister',
    roleLabel: 'Card Dealer · Copperhead Tavern',
    role: 'dealer',
    x: -255.4,
    z: -156.8,
    heading: -0.5,
    indoorFloorBoost: 0.2,
    coatColor: '#242329',
    shirtColor: '#eae2d6',
    hatColor: '#19171c',
    greeting:
      'Care to test your nerve at Frontier Blackjack, Vance? Twenty-one pays out double in cold hard dollars.',
    rumor:
      'Copper Wells Station sits just north of the headframes if you want to catch the Western Pacific train.',
  },
  {
    id: 'npc_henri',
    name: 'Henri LeBlanc',
    roleLabel: 'Tailor · Copper Wells',
    role: 'townsfolk',
    x: -222.0,
    z: -133.8,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#e6dfd1',
    shirtColor: '#ffffff',
    hatColor: null,
    greeting:
      'Bonjour, monsieur! For a proper beard trim or Stetson fitting, ride south to Don Carlos at Silver Spur Barber & Bathhouse.',
    rumor:
      'Right here in Copper Wells, visit Copper Wells Livery Stable for horses and Copper Wells General Provisions for supplies!',
  },
  // Designated Copper Wells Shops (2 of 2)
  {
    id: 'npc_shop_copper_stable',
    name: 'Caleb Bridger',
    roleLabel: 'Stable Master · Copper Wells Livery Stable',
    role: 'townsfolk',
    worldCoords: true,
    x: -1039.25,
    z: -711,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    shopKind: 'stable',
    shopName: 'Copper Wells Livery Stable',
    shopCenterX: -1042,
    shopCenterZ: -711,
    coatColor: '#5c412d',
    shirtColor: '#cfc1a9',
    hatColor: '#362418',
    greeting:
      'Welcome to Copper Wells Livery Stable! Browse mountain-bred stallions, Arabians, and swift frontier mustangs.',
    rumor:
      'Ironwood Town up northeast also runs a Livery Stable if you ever need to swap mounts on the railhead.',
  },
  {
    id: 'npc_shop_copper_general',
    name: 'Mabel Mercer',
    roleLabel: 'Provisioner · Copper Wells General Provisions',
    role: 'townsfolk',
    worldCoords: true,
    x: -1039.25,
    z: -768,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    shopKind: 'general',
    shopName: 'Copper Wells General Provisions',
    shopCenterX: -1042,
    shopCenterZ: -768,
    coatColor: '#485447',
    shirtColor: '#f0e6d2',
    hatColor: null,
    greeting:
      'Step right up to the counter! Stock up on warming mountain tonics, salted provisions, and oatcakes for your horse.',
    rumor:
      'Conductor Owen Briggs sells $12 rail tickets right on the Copper Wells Lumberyard platform north of town.',
  },
  {
    id: 'npc_clara_inn',
    name: 'Hannah Lind',
    roleLabel: 'Innkeeper · Pine Ridge Inn',
    role: 'innkeeper',
    x: -258.5,
    z: -132.5,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#5c493e',
    shirtColor: '#ede4d5',
    hatColor: null,
    greeting:
      'Welcome to Pine Ridge Inn! Rest your legs after climbing the foothills and wake up to crisp mountain sunlight.',
    rumor:
      'Miners say you can hear the steam train’s brass whistle echoing through the timber valley from half a mile away.',
  },
  {
    id: 'npc_pete',
    name: 'Prospector Pete',
    roleLabel: 'Silver Miner · Copper Wells',
    role: 'townsfolk',
    x: -239,
    z: -156,
    heading: 0,
    patrolPoints: [
      [-239, -156],
      [-239, -172],
      [-245, -142],
      [-234, -124],
    ],
    coatColor: '#5c4b3c',
    shirtColor: '#9e8c74',
    hatColor: '#3d2f24',
    greeting:
      'Hee-haw! Copper Wells is booming! Fifty miners, a sawmill, tavern, inn, and a brand-new Hair Saloon!',
    rumor:
      'Ride southeast across the desert flats to Silver Spur if you haven’t explored the adobe mission yet!',
    rumorWaypoint: { x: 245, z: 215, label: 'Silver Spur' },
  },

  // ================= SILVER SPUR =================
  {
    id: 'npc_sofia',
    name: 'Doña Sofia Reyes',
    roleLabel: 'Innkeeper · Silver Spur Inn',
    role: 'innkeeper',
    x: 222.8,
    z: 215.5,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#5f2d28',
    shirtColor: '#efe2ce',
    hatColor: null,
    greeting:
      'Bienvenidos, Silas Vance. Rest inside our cool adobe walls and wake refreshed at dawn or golden sunset.',
    rumor:
      'A chest of old Spanish doubloons rests near the twin-bell mission north of the plaza.',
  },
  {
    id: 'npc_mateo',
    name: 'Mateo Castillo',
    roleLabel: 'Cantina Barkeep · El Sol Cantina',
    role: 'barkeep',
    x: 268.8,
    z: 212.2,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    coatColor: '#2d2420',
    shirtColor: '#e8dcc7',
    hatColor: null,
    greeting:
      'Buenas tardes, amigo! Shade from the sun, mezcal at the bar, Esteban on piano, and cards at the green felt!',
    rumor:
      'Silver Spur Station lies just south of our colorful market stalls—buy a $15 ticket and ride the express north.',
    rumorWaypoint: { x: 420, z: -420, label: 'Ironwood Rail Depot' },
  },
  {
    id: 'npc_esteban',
    name: 'Esteban Cruz',
    roleLabel: 'Cantina Pianist · El Sol Cantina',
    role: 'pianist',
    x: 267.6,
    z: 209.2,
    heading: Math.PI,
    indoorFloorBoost: 0.2,
    coatColor: '#692a22',
    shirtColor: '#f2e6d0',
    hatColor: '#2a1d15',
    greeting:
      'Musica for the desert soul! Sit by the cantina bar or try your hand at the card table, señor.',
    rumor:
      'Vaquero Luis outside knows every mustang bloodline in the southern mesas.',
  },
  {
    id: 'npc_rosa_cards',
    name: 'Rosa Delgado',
    roleLabel: 'Card Dealer · El Sol Cantina',
    role: 'dealer',
    x: 265.4,
    z: 211.2,
    heading: 0.6,
    indoorFloorBoost: 0.2,
    coatColor: '#8c3b2b',
    shirtColor: '#f0e2c8',
    hatColor: null,
    greeting:
      'Care for a hand of Saloon Blackjack, cowboy? Win hands here to grow your bankroll and progress toward 100% completion.',
    rumor:
      'Don Carlos runs Barbería del Sol right across the plaza if you want a desert shave.',
  },
  // Designated Silver Spur Shops (2 of 2)
  {
    id: 'npc_shop_silver_gunsmith',
    name: 'Hector Navarro',
    roleLabel: 'Gunsmith · Silver Spur Gunsmith',
    role: 'townsfolk',
    worldCoords: true,
    x: 1123.75,
    z: 930,
    heading: Math.PI / 2,
    indoorFloorBoost: 0.2,
    shopKind: 'gunsmith',
    shopName: 'Silver Spur Gunsmith',
    shopCenterX: 1121,
    shopCenterZ: 930,
    coatColor: '#4a2b24',
    shirtColor: '#e6d7be',
    hatColor: '#261812',
    greeting:
      'Buenas, Silas! Keep your piece holstered inside the shop—take a look at our engraved revolvers, repeaters, and brass shells.',
    rumor:
      'Don Carlos runs Silver Spur Barber & Bathhouse right across the adobe plaza.',
  },
  {
    id: 'npc_carlos',
    name: 'Don Carlos',
    roleLabel: 'Master Barber · Silver Spur Barber & Bathhouse',
    role: 'barber',
    worldCoords: true,
    x: 1079.2,
    z: 968,
    heading: -Math.PI / 2,
    indoorFloorBoost: 0.2,
    shopKind: 'barber',
    shopName: 'Silver Spur Barber & Bathhouse',
    shopCenterX: 1081,
    shopCenterZ: 968,
    coatColor: '#e8e0d2',
    shirtColor: '#ffffff',
    hatColor: null,
    greeting:
      'Welcome to Silver Spur Barber & Bathhouse! Step up for a hot-towel shave, beard styling, or a fresh desert Stetson.',
    rumor:
      'Look beside our woven market stalls south of the well for a gilded pair of vaquero spurs.',
  },
  {
    id: 'npc_luis',
    name: 'Vaquero Luis',
    roleLabel: 'Horse Wrangler · Silver Spur',
    role: 'townsfolk',
    x: 248,
    z: 208,
    heading: -0.5,
    patrolPoints: [
      [248, 208],
      [252, 224],
      [240, 224],
      [240, 206],
    ],
    coatColor: '#754c32',
    shirtColor: '#d9ccb6',
    hatColor: '#2c1e15',
    greeting:
      'Buenas, rider! Visit Silver Spur Gunsmith for iron, or take the $12 express from Silver Spur Station north to the Livery Stables!',
    rumor:
      'Drybone Gulch lies straight northwest along the wagon road.',
    rumorWaypoint: { x: 115, z: -35, label: 'Drybone Gulch' },
  },

  // ================= IRONWOOD TOWN (Designated Shops 2 of 2) =================
  {
    id: 'npc_shop_ironwood_general',
    name: 'Gideon Hart',
    roleLabel: 'Provisioner · Ironwood General Provisions',
    role: 'townsfolk',
    worldCoords: true,
    x: 1546,
    z: -1569.75,
    heading: Math.PI,
    indoorFloorBoost: 0.2,
    shopKind: 'general',
    shopName: 'Ironwood General Provisions',
    shopCenterX: 1546,
    shopCenterZ: -1567,
    coatColor: '#3a424d',
    shirtColor: '#e9e1d2',
    hatColor: null,
    greeting:
      'Welcome to Ironwood General Provisions! Fresh rail-shipped tonics, trail rations, and medical supplies straight off the express.',
    rumor:
      'Head down the south connector road to Ironwood Rail Depot—Conductor Arthur Finch sells $12 tickets right by the ticket hall.',
  },
  {
    id: 'npc_shop_ironwood_stable',
    name: 'Tessa Kincaid',
    roleLabel: 'Stable Master · Ironwood Livery Stable',
    role: 'townsfolk',
    worldCoords: true,
    x: 1450,
    z: -1514.25,
    heading: 0,
    indoorFloorBoost: 0.2,
    shopKind: 'stable',
    shopName: 'Ironwood Livery Stable',
    shopCenterX: 1450,
    shopCenterZ: -1517,
    coatColor: '#69422e',
    shirtColor: '#ded1bc',
    hatColor: '#2b1c14',
    greeting:
      'Welcome to Ironwood Livery Stable! Trade up to a fresh thoroughbred or saddle one of your owned mounts right here on the plateau.',
    rumor:
      'Keep an eye near Ironwood Rail Depot siding for a Golden Spike keepsake left by the rail crew.',
  },
];

const CROWD_FIRST_NAMES = [
  'Caleb', 'Jesse', 'Mabel', 'Nora', 'Eli', 'Sam', 'Hattie', 'Walter', 'Frank', 'Grace',
  'Otis', 'Nellie', 'Hank', 'Bessie', 'Roy', 'Clara', 'Virgil', 'Dora', 'Lester', 'Pearl',
  'Diego', 'Lucia', 'Tomas', 'Elena', 'Ramon', 'Carmen', 'Hector', 'Ines', 'Gideon', 'Rose',
];
const CROWD_LINES = [
  'Fine weather for riding across the mesas today, stranger.',
  'Did you hear the Western Pacific Express pull into the station? Loud enough to shake the floorboards!',
  'If you step inside the saloon, the piano player’s been going all afternoon and the card table’s open.',
  'I got a clean trim over at the Hair Saloon earlier—best ten dollars in Red Mesa Territory.',
  'Folks say there are twelve hidden frontier relics tucked around the towns and canyon rim.',
  'Watch your step on the railway tracks if you hear that brass whistle blowing!',
  'Drybone Gulch, Copper Wells, and Silver Spur each have their own inn and saloon—worth exploring every corner.',
];

const STATION_PASSENGER_LINES = [
  'Waiting on the Western Pacific Express—hear it runs three times faster between depots now!',
  'Got my carpetbag packed and a ticket for Ironwood Depot. These new grand terminals are something else.',
  'Nothing beats grabbing a bench in the shade under the train shed while watching the locomotives roll in.',
  'Both tracks stay busy all day—one express bound east and the Overland bound west.',
  'Make sure you step back from the platform edge when that wide boiler steams into the station!',
];

const NPC_PERSONALITIES: readonly NpcPersonality[] = [
  'friendly',
  'gruff',
  'nervous',
  'cheerful',
  'stoic',
  'rowdy',
];

const PERSONALITY_GREETINGS: Record<NpcPersonality, readonly string[]> = {
  friendly: [
    'Howdy, traveler! Always good to see a steady rider passing through town.',
    'Welcome to our corner of Red Mesa, friend. Let me know if you need directions.',
    'Mighty fine day on the frontier—hope your mount’s keeping strong out on the trail!',
  ],
  gruff: [
    'Hmph. Keep your hands off your iron while you’re walking past me, stranger.',
    'Ain’t got much time for small talk. Say what you want and ride on.',
    'Dust in my boots, sun in my eyes… what is it you’re after?',
  ],
  nervous: [
    'Whoa! Didn’t hear you coming up behind me—been jumpy since outlaws hit Cinder Ridge.',
    'Everything quiet out on the canyon roads? I keep hearing hoofbeats and gunfire…',
    'S-sorry, stranger—my nerves are rattled from that locomotive whistle!',
  ],
  cheerful: [
    'Well howdy there, partner! Ain’t this frontier sunshine just grand today?',
    'Tip of the hat to ya! Piano’s playing over at the saloon and the whole town’s lively!',
    'Good to see a friendly face! Nothing beats a bright day in Red Mesa Territory!',
  ],
  stoic: [
    'Quiet wind off the mesas today. Ride steady, stranger.',
    'Folks rush too much around these rail towns. Best to watch the horizon and take your time.',
    'Trains come and go, storms roll through. Red Mesa endures.',
  ],
  rowdy: [
    'Ha! Look at that stride—you look like somebody who knows how to handle a wild night at the saloon!',
    'Hey partner! Buy a round at the mahogany or try your luck at twenty-one—life’s too short to sit quiet!',
    'Whoo-ee! Wait till you hear that express engine roar past the timber trestle!',
  ],
};

const DEFAULT_NPC_INTERACTIONS_TEXT = `Interactions:

Wheres the nearest gun store
----------------------------
Player - Hey. Hey you. Where's the nearest gun store.
NPC - Just over there. Has the big sign "Gun Store <sarcastically>". You can't miss it.
Player - Thanks.

Purchasing a ticket
-------------------
Player - One single train ticket.
Conductor - <cheerfully> Enjoy your ride *Player recieves train ticket into inventory*
Player - Thanks.
`;

export function parseNpcInteractionsTranscript(rawText: string): ParsedNpcTranscriptSection[] {
  if (!rawText || typeof rawText !== 'string') return [];
  const normalized = rawText.replace(/\r\n/g, '\n');
  const interactionsMatch = /^interactions\s*:\s*$/im.exec(normalized);
  const body = interactionsMatch
    ? normalized.slice(interactionsMatch.index + interactionsMatch[0].length)
    : normalized;
  const rawLines = body.split('\n');
  const sections: ParsedNpcTranscriptSection[] = [];
  let current: ParsedNpcTranscriptSection | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    // Detect section heading followed by dashed/equals underline
    const nextLine = i + 1 < rawLines.length ? rawLines[i + 1].trim() : '';
    if (/^[-=]{3,}$/.test(nextLine)) {
      const normalizedKey = line.toLowerCase().replace(/[^a-z0-9]/g, '');
      current = { title: line, normalizedKey, lines: [] };
      sections.push(current);
      i++; // skip divider line
      continue;
    }
    if (!current) continue;
    const speakerMatch = /^([A-Za-z][A-Za-z0-9' ]{0,24})\s*-\s*(.+)$/.exec(line);
    if (!speakerMatch) continue;
    const rawSpeaker = speakerMatch[1].trim();
    let rawSpeech = speakerMatch[2].trim();

    let speaker = rawSpeaker;
    if (/^player$/i.test(rawSpeaker)) speaker = 'Player';
    else if (/^conductor$/i.test(rawSpeaker)) speaker = 'Conductor';
    else if (/^npc$/i.test(rawSpeaker)) speaker = 'NPC';

    // Extract inline <tone> tag (e.g. <sarcastically>, <cheerfully>)
    let tone: string | undefined;
    const toneMatch = /<([^<>]{1,32})>/.exec(rawSpeech);
    if (toneMatch) {
      tone = toneMatch[1].trim();
    }
    rawSpeech = rawSpeech.replace(/<[^<>]{1,32}>/g, '');
    // Strip *stage directions* cleanly
    rawSpeech = rawSpeech.replace(/\*[^*]+\*/g, '');
    // Normalize spaces and remove stray space ONLY before a closing quote or punctuation (preserving space before opening quotes!)
    rawSpeech = rawSpeech
      .replace(/\s+/g, ' ')
      .replace(/\s+"(?=[.,!?;:\s]|$)/g, '"')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim();
    if (!rawSpeech) continue;

    const entry: NpcCaptionLine = tone ? { speaker, text: rawSpeech, tone } : { speaker, text: rawSpeech };
    current.lines.push(entry);
  }

  return sections.filter((s) => s.lines.length > 0);
}

const FRONTIER_WORD_DICT: readonly string[] = [
  'generalstore', 'trainstation', 'trainticket', 'lumberyard', 'bathhouse', 'provisions', 'directions', 'copperwells',
  'silverspur', 'purchasing', 'wheresthe', 'direction', 'conductor', 'onesingle', 'gunsmith', 'gunstore', 'location',
  'ironwood', 'treasure', 'purchase', 'delivery', 'mountain', 'mountains', 'stranger', 'nearest', 'closest', 'bandits',
  'outlaws', 'robbery', 'deliver', 'sheriff', 'marshal', 'partner', 'weather', 'whiskey', 'cantina', 'sawmill',
  'tickets', 'drybone', 'redrock', 'stables', 'station', 'livery', 'barber', 'saloon', 'tavern', 'stable',
  'single', 'ticket', 'bounty', 'mission', 'bandit', 'outlaw', 'wanted', 'canyon', 'hollow', 'cinder', 'bridge',
  'showme', 'wheres', 'whats', 'where', 'there', 'their', 'about', 'cargo', 'relic', 'stash',
  'rumors', 'rumor', 'trail', 'horse', 'horses', 'train', 'depot', 'store', 'goods', 'hotel',
  'gulch', 'wells', 'ridge', 'creek', 'river', 'water', 'poker', 'cards', 'mines', 'woods',
  'forest', 'howdy', 'hello', 'greet', 'friend', 'place', 'local', 'money', 'quest', 'shops',
  'what', 'when', 'with', 'from', 'that', 'this', 'have', 'need', 'find', 'show', 'tell', 'talk',
  'chat', 'help', 'work', 'lost', 'gold', 'camp', 'town', 'mesa', 'spur', 'rail', 'road', 'shop',
  'guns', 'mine', 'peak', 'nice', 'news', 'here', 'near', 'best', 'good', 'one', 'the', 'are', 'you',
  'can', 'for', 'and', 'any', 'way', 'day', 'gun', 'bar', 'inn', 'job', 'get', 'buy', 'see',
  'out', 'off', 'old', 'new', 'big', 'red', 'is', 'me', 'my', 'to', 'of', 'in', 'at', 'on',
  'do', 'go', 'up', 'we', 'us', 'an', 'a', 'i',
];

function splitConcatenatedWords(token: string): string[] {
  const lower = token.toLowerCase();
  if (lower.length <= 3) return [lower];
  const out: string[] = [];
  let pos = 0;
  while (pos < lower.length) {
    let matched = '';
    for (let d = 0; d < FRONTIER_WORD_DICT.length; d++) {
      const w = FRONTIER_WORD_DICT[d];
      if (lower.startsWith(w, pos) && w.length > matched.length) {
        matched = w;
      }
    }
    if (matched) {
      if (matched === 'wheresthe') {
        out.push('wheres', 'the');
      } else if (matched === 'gunstore') {
        out.push('gun', 'store');
      } else if (matched === 'generalstore') {
        out.push('general', 'store');
      } else if (matched === 'trainstation') {
        out.push('train', 'station');
      } else if (matched === 'trainticket') {
        out.push('train', 'ticket');
      } else if (matched === 'onesingle') {
        out.push('one', 'single');
      } else if (matched === 'showme') {
        out.push('show', 'me');
      } else if (matched === 'copperwells') {
        out.push('copper', 'wells');
      } else if (matched === 'silverspur') {
        out.push('silver', 'spur');
      } else {
        out.push(matched);
      }
      pos += matched.length;
    } else {
      // Collect unknown contiguous letters until next dictionary hit
      let end = pos + 1;
      while (end < lower.length) {
        let hitNext = false;
        for (let d = 0; d < FRONTIER_WORD_DICT.length; d++) {
          const w = FRONTIER_WORD_DICT[d];
          if (w.length >= 3 && lower.startsWith(w, end)) {
            hitNext = true;
            break;
          }
        }
        if (hitNext) break;
        end++;
      }
      out.push(lower.slice(pos, end));
      pos = end;
    }
  }
  return out;
}

function detectTargetKeyFromText(compact: string): string | undefined {
  if (/gun|weapon|ammo|revolver|rifle|shotgun|smith/.test(compact)) return 'gunstore';
  if (/general|provision|suppl|tonic|grocer/.test(compact)) return 'generalstore';
  if (/stable|livery|horse|mount/.test(compact)) return 'stable';
  if (/barber|shave|hair|bathhouse/.test(compact)) return 'barber';
  if (/lumber|sawmill/.test(compact)) return 'lumberyard';
  if (/train|station|depot|rail/.test(compact)) return 'station';
  if (/saloon|cantina|tavern|whiskey|bar|poker|inn|hotel/.test(compact)) return 'saloon';
  if (/bandit|outlaw|cinder/.test(compact)) return 'cinder';
  if (/drybone/.test(compact)) return 'drybone';
  if (/copper/.test(compact)) return 'copperwells';
  if (/silver/.test(compact)) return 'silverspur';
  if (/ironwood/.test(compact)) return 'ironwood';
  if (/mesa|redrock|canyon/.test(compact)) return 'mesa';
  if (/river|creek|hollow|bridge/.test(compact)) return 'river';
  return undefined;
}

function matchTranscriptSection(
  compact: string,
  sections?: readonly ParsedNpcTranscriptSection[]
): ParsedNpcTranscriptSection | undefined {
  if (!sections || sections.length === 0) return undefined;
  // 1. Exact or substring match against section title
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (s.normalizedKey === compact || compact.includes(s.normalizedKey) || s.normalizedKey.includes(compact)) {
      return s;
    }
  }
  // 2. Match against any spoken line in the section (e.g. "onesingletrainticket" matches "One single train ticket.")
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    for (let j = 0; j < s.lines.length; j++) {
      const normLine = s.lines[j].text.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normLine.length >= 6 && (normLine.includes(compact) || compact.includes(normLine))) {
        return s;
      }
    }
  }
  // 3. Domain keyword match (ticket / gunstore / etc.)
  if (/ticket/.test(compact)) {
    const found = sections.find((s) => /ticket/.test(s.normalizedKey));
    if (found) return found;
  }
  if (/gunstore|gunsmith/.test(compact)) {
    const found = sections.find((s) => /gunstore|gunsmith/.test(s.normalizedKey));
    if (found) return found;
  }
  return undefined;
}

export function parseNpcInteractionFilename(
  filename: string,
  url: string,
  transcriptSections?: readonly ParsedNpcTranscriptSection[]
): DynamicNpcInteractionFile {
  const baseName = filename.split(/[\\/]/).pop() ?? filename;
  const noExt = baseName.replace(/\.[^.]+$/, '');
  const stripped = noExt.replace(/^(?:interaction|npc|voice|line)[-_\s]+/i, '').trim() || noExt;
  const slug = stripped.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'interaction';
  const compact = stripped.toLowerCase().replace(/[^a-z0-9]/g, '');

  // Split camelCase, hyphens, underscores, and spaces first, then split long concatenated lowercase chunks
  const rawParts = stripped
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const words: string[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const p = rawParts[i];
    if (p.length >= 7 && /^[a-z]+$/i.test(p)) {
      const split = splitConcatenatedWords(p);
      for (let j = 0; j < split.length; j++) words.push(split[j]);
    } else {
      words.push(p.toLowerCase());
    }
  }

  const isTicket = /(trainticket|singleticket|buyticket|purchas.*ticket|ticket)/.test(compact);
  const isConductorOnly = isTicket || /conductor/.test(compact);
  const isShopkeeperOnly = !isConductorOnly && /(shopkeeper|merchant)/.test(compact);
  const roleFilter: 'conductor' | 'shopkeeper' | 'any' = isConductorOnly
    ? 'conductor'
    : isShopkeeperOnly
    ? 'shopkeeper'
    : 'any';

  const isQuest =
    !isTicket &&
    /(quest|bounty|mission|job|help|bandit|outlaw|robbery|cargo|deliver|lost|wanted|treasure|stash)/.test(compact);
  const isWaypoint =
    !isTicket && !isQuest && /(where|nearest|closest|direction|find|showme|location|wayto)/.test(compact);

  const targetKey = detectTargetKeyFromText(compact);

  // Format clean human-readable label
  const formatWord = (w: string, idx: number, titleCase: boolean): string => {
    if (w === 'wheres') return idx === 0 ? "Where's" : "where's";
    if (w === 'whats') return idx === 0 ? "What's" : "what's";
    if (w === 'i') return 'I';
    if (idx === 0 || titleCase) {
      if (!titleCase || idx === 0 || !['the', 'of', 'in', 'at', 'to', 'for', 'on', 'a', 'an'].includes(w)) {
        return w.charAt(0).toUpperCase() + w.slice(1);
      }
    }
    return w;
  };

  let label: string;
  let questTitle: string | undefined;

  if (isQuest) {
    const cleanQuestWords = words[0] === 'quest' && words.length > 1 ? words.slice(1) : words;
    questTitle = cleanQuestWords.map((w, idx) => formatWord(w, idx, true)).join(' ') || 'Frontier Errand';
    label = `Quest: ${questTitle}`;
  } else if (isWaypoint) {
    const sentence = words.map((w, idx) => formatWord(w, idx, false)).join(' ');
    label = sentence.endsWith('?') ? sentence : `${sentence}?`;
  } else {
    const isQuestion = /^(wheres|whats|where|what|who|how|can|do|is|are)/.test(words[0] ?? '');
    const formatted = words.map((w, idx) => formatWord(w, idx, !isQuestion)).join(' ');
    label = isQuestion && !formatted.endsWith('?') ? `${formatted}?` : formatted;
  }

  const matchedSection = matchTranscriptSection(compact, transcriptSections);
  const captions = matchedSection ? matchedSection.lines.map((l) => ({ ...l })) : undefined;

  return {
    id: `dyn_${slug}`,
    filename: baseName,
    url,
    label,
    actionKind: isQuest ? 'quest' : isWaypoint ? 'waypoint' : 'chat',
    targetKey,
    questTitle,
    captions,
    roleFilter,
  };
}

function compassDirectionTo(fromX: number, fromZ: number, toX: number, toZ: number): string {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  if (Math.hypot(dx, dz) < 165) return 'just down the street';
  // World +X = East, -X = West, -Z = North, +Z = South
  const angle = Math.atan2(dx, -dz); // 0 = North, +PI/2 = East, PI = South, -PI/2 = West
  const deg = ((angle * 180) / Math.PI + 360) % 360;
  if (deg < 22.5 || deg >= 337.5) return 'north';
  if (deg < 67.5) return 'northeast';
  if (deg < 112.5) return 'east';
  if (deg < 157.5) return 'southeast';
  if (deg < 202.5) return 'south';
  if (deg < 247.5) return 'southwest';
  if (deg < 292.5) return 'west';
  return 'northwest';
}

function buildGunStoreDirections(
  fromX: number,
  fromZ: number,
  personality: NpcPersonality
): { text: string; waypoint: { x: number; z: number; label: string } } {
  const dryboneDist = Math.hypot(99 - fromX, 6 - fromZ);
  const silverDist = Math.hypot(1121 - fromX, 930 - fromZ);
  const useDrybone = dryboneDist <= silverDist;
  const shopName = useDrybone ? 'Drybone Gunsmith' : 'Silver Spur Gunsmith';
  const townName = useDrybone ? 'Drybone Gulch' : 'Silver Spur';
  const keeper = useDrybone ? 'Harlan Colt' : 'Hector Navarro';
  const waypoint = useDrybone
    ? { x: 99, z: 6, label: 'Drybone Gunsmith' }
    : { x: 1121, z: 930, label: 'Silver Spur Gunsmith' };
  const dir = compassDirectionTo(fromX, fromZ, waypoint.x, waypoint.z);
  const locPhrase = dir === 'just down the street' ? `just down the street here in ${townName}` : `${dir} over in ${townName}`;

  let text: string;
  switch (personality) {
    case 'gruff':
      text = `“Hmph. Nearest gun store’s ${shopName}, ${locPhrase}. Keep your piece holstered inside or ${keeper} won’t serve ya. Marked it on your map.”`;
      break;
    case 'nervous':
      text = `“G-gun store?! You ain’t looking for trouble here, are ya? ${shopName} is ${locPhrase}—ask for ${keeper}. Here, I marked it for ya!”`;
      break;
    case 'cheerful':
      text = `“You’re in luck, partner! ${shopName} is ${locPhrase}—${keeper}’s got the finest Schofields and repeaters in Red Mesa! I marked it right on your map!”`;
      break;
    case 'stoic':
      text = `“${shopName}. ${locPhrase}. ${keeper} trades good steel for fair coin. I have marked it for you.”`;
      break;
    case 'rowdy':
      text = `“Ha! Lookin’ to pack some serious iron, eh?! Head ${locPhrase} to ${shopName}—${keeper}’s got coach shotguns that’ll wake the whole canyon! Marked it!”`;
      break;
    default:
      text = `“Why sure, friend! Head ${locPhrase} to ${shopName}—${keeper} will fix you up with fine firearms and ammo. I’ve marked it on your map!”`;
      break;
  }
  return { text, waypoint };
}

type FaceTextureVariant = 'rugged' | 'mustache' | 'clean' | 'weathered';

/**
 * Procedural 512x256 Canvas Face Texture aligned EXACTLY to createSculptedHumanHead() SphereGeometry UVs:
 * Front face (-Z) sits at u = 0.75 (x = 384), sculpted eye sockets at u = 0.75 +/- 0.055 & y = 0.48 * H.
 */
function createFrontierFaceTexture(variant: FaceTextureVariant): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 1. Natural warm frontier skin base with subtle sun-weathered vertical & cheek shading
  const baseTone =
    variant === 'weathered' ? '#c8926e' : variant === 'clean' ? '#d8a684' : '#cfa07d';
  const skinGrad = ctx.createLinearGradient(0, 0, 0, H);
  skinGrad.addColorStop(0.0, '#b98260');
  skinGrad.addColorStop(0.32, baseTone);
  skinGrad.addColorStop(0.68, baseTone);
  skinGrad.addColorStop(1.0, '#a37152');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle weathered skin freckles/pores & warm sunburn across nose/cheeks (front centered at u = 0.75 -> fx = 384)
  const fx = W * 0.75;
  const cheekGlow = ctx.createRadialGradient(fx, H * 0.54, 4, fx, H * 0.54, 72);
  cheekGlow.addColorStop(0, 'rgba(182, 92, 68, 0.22)');
  cheekGlow.addColorStop(1, 'rgba(182, 92, 68, 0)');
  ctx.fillStyle = cheekGlow;
  ctx.fillRect(fx - 80, H * 0.4, 160, H * 0.32);

  // Subtle forehead sunlit highlight
  const browHi = ctx.createRadialGradient(fx, H * 0.37, 4, fx, H * 0.37, 42);
  browHi.addColorStop(0, 'rgba(255, 228, 200, 0.22)');
  browHi.addColorStop(1, 'rgba(255, 228, 200, 0)');
  ctx.fillStyle = browHi;
  ctx.fillRect(fx - 54, H * 0.26, 108, H * 0.22);

  // 2. Hairline across crown, back of head (+Z around u=0.25 -> x=128) & sideburns near temples
  const hairCol =
    variant === 'weathered' ? '#4a3d34' : variant === 'mustache' ? '#2c1e16' : '#3a291e';
  ctx.fillStyle = hairCol;
  // Crown & top hair
  ctx.fillRect(0, 0, W, H * 0.26);
  // Back of head hair (+Z is u = 0..0.55 & 0.95..1.0)
  ctx.beginPath();
  ctx.moveTo(0, H * 0.24);
  ctx.lineTo(W * 0.56, H * 0.24);
  ctx.quadraticCurveTo(W * 0.59, H * 0.44, W * 0.54, H * 0.64);
  ctx.quadraticCurveTo(W * 0.28, H * 0.78, 0, H * 0.66);
  ctx.closePath();
  ctx.fill();
  // Wrap right side hair cleanly around seam u = 0.94..1.0
  ctx.beginPath();
  ctx.moveTo(W * 0.94, H * 0.24);
  ctx.lineTo(W, H * 0.24);
  ctx.lineTo(W, H * 0.66);
  ctx.quadraticCurveTo(W * 0.92, H * 0.55, W * 0.94, H * 0.24);
  ctx.closePath();
  ctx.fill();
  // Soft forehead hairline arch above face
  ctx.beginPath();
  ctx.moveTo(fx - 76, H * 0.25);
  ctx.quadraticCurveTo(fx, H * 0.33, fx + 76, H * 0.25);
  ctx.lineTo(fx + 76, H * 0.18);
  ctx.lineTo(fx - 76, H * 0.18);
  ctx.closePath();
  ctx.fill();

  // 3. Sculpted Eye Sockets, Crisp Eyes (Sclera, Iris, Pupil, Catchlight) & Expressive Brows
  const eyeY = H * 0.482;
  const eyeOffset = W * 0.055; // exact sculpted eye socket offset +/- 28.2px
  const irisColor =
    variant === 'clean' ? '#4f6d7a' : variant === 'weathered' ? '#584434' : '#4a3522';

  for (const s of [-1, 1]) {
    const ex = fx + s * eyeOffset;
    // Warm socket shadow
    const sockGrad = ctx.createRadialGradient(ex, eyeY, 2, ex, eyeY, 15);
    sockGrad.addColorStop(0, 'rgba(95, 58, 38, 0.36)');
    sockGrad.addColorStop(1, 'rgba(95, 58, 38, 0)');
    ctx.fillStyle = sockGrad;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, 15, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eye white (sclera)
    ctx.fillStyle = '#f3ece4';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, 9.5, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rich iris
    ctx.fillStyle = irisColor;
    ctx.beginPath();
    ctx.arc(ex, eyeY, 4.3, 0, Math.PI * 2);
    ctx.fill();

    // Dark pupil
    ctx.fillStyle = '#14100d';
    ctx.beginPath();
    ctx.arc(ex, eyeY, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Bright specular catchlight
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 1.4, eyeY - 1.4, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // Upper eyelid & lash line
    ctx.strokeStyle = '#362318';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY - 0.8, 9.8, 5.2, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    // Lower lid soft crease
    ctx.strokeStyle = 'rgba(110, 68, 46, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY + 1.2, 8.8, 4.2, 0, Math.PI * 0.14, Math.PI * 0.86);
    ctx.stroke();

    // Expressive frontier eyebrow
    ctx.strokeStyle = hairCol;
    ctx.lineWidth = variant === 'clean' ? 3.2 : 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - s * 10, H * 0.432);
    ctx.quadraticCurveTo(ex + s * 1, H * 0.415, ex + s * 11, H * 0.436);
    ctx.stroke();
  }

  // 4. Nose bridge highlight, subtle wing shading & nostrils
  ctx.strokeStyle = 'rgba(255, 224, 198, 0.34)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(fx, H * 0.465);
  ctx.lineTo(fx, H * 0.562);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(105, 62, 42, 0.42)';
  ctx.lineWidth = 1.6;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(fx + s * 5.2, H * 0.49);
    ctx.quadraticCurveTo(fx + s * 8.2, H * 0.55, fx + s * 7.2, H * 0.575);
    ctx.stroke();
    // Nostril
    ctx.fillStyle = 'rgba(72, 40, 28, 0.58)';
    ctx.beginPath();
    ctx.ellipse(fx + s * 4.4, H * 0.578, 2.5, 1.5, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Natural mouth & lip shading
  const mouthY = H * 0.648;
  ctx.fillStyle = variant === 'clean' ? 'rgba(166, 88, 72, 0.68)' : 'rgba(148, 78, 62, 0.62)';
  ctx.beginPath();
  ctx.moveTo(fx - 13, mouthY);
  ctx.quadraticCurveTo(fx, mouthY - 4.2, fx + 13, mouthY);
  ctx.quadraticCurveTo(fx, mouthY + 5.8, fx - 13, mouthY);
  ctx.fill();
  ctx.strokeStyle = 'rgba(82, 42, 32, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(fx - 13.5, mouthY);
  ctx.quadraticCurveTo(fx, mouthY + (variant === 'clean' ? 1.8 : 0.4), fx + 13.5, mouthY);
  ctx.stroke();

  // 6. Variant facial hair: rugged stubble, handlebar mustache, or weathered beard
  if (variant === 'rugged' || variant === 'weathered') {
    const stubGrad = ctx.createRadialGradient(fx, H * 0.71, 6, fx, H * 0.70, 56);
    stubGrad.addColorStop(0, variant === 'weathered' ? 'rgba(54, 40, 30, 0.52)' : 'rgba(58, 42, 32, 0.32)');
    stubGrad.addColorStop(1, 'rgba(58, 42, 32, 0)');
    ctx.fillStyle = stubGrad;
    ctx.fillRect(fx - 64, H * 0.58, 128, H * 0.28);
  }
  if (variant === 'mustache' || variant === 'weathered') {
    ctx.fillStyle = hairCol;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(fx, H * 0.614);
      ctx.quadraticCurveTo(fx + s * 14, H * 0.602, fx + s * 24, H * 0.632);
      ctx.quadraticCurveTo(fx + s * 14, H * 0.638, fx, H * 0.629);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (variant === 'weathered') {
    // Cheek laugh/squint lines
    ctx.strokeStyle = 'rgba(92, 54, 36, 0.35)';
    ctx.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(fx + s * 10, H * 0.575);
      ctx.quadraticCurveTo(fx + s * 19, H * 0.62, fx + s * 16, H * 0.675);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural 512x512 Western Vest / Coat Lapel / Shirt V-Front / Leather Belt & Brass Buckle texture
 * aligned EXACTLY to createSculptedTorso() LatheGeometry UVs (front chest -Z at u = 0.50 -> x = 256).
 * Neutral high-value base preserves per-instance coat/vest color tinting cleanly!
 */
function createFrontierTorsoTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // High-value neutral woven wool/canvas base (tinted cleanly by material/instance coat color!)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, '#f2eee8');
  baseGrad.addColorStop(0.5, '#e6e0d8');
  baseGrad.addColorStop(1.0, '#c8c0b6');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle vertical woven wool grain
  ctx.fillStyle = 'rgba(0, 0, 0, 0.035)';
  for (let x = 0; x < W; x += 4) {
    ctx.fillRect(x, 0, 1.5, H);
  }

  const cx = W * 0.5; // Front center (-Z on LatheGeometry!)

  // 1. Crisp light collared shirt V-opening at center chest
  ctx.fillStyle = '#faf6ef';
  ctx.beginPath();
  ctx.moveTo(cx - 48, 0);
  ctx.lineTo(cx + 48, 0);
  ctx.lineTo(cx + 30, H * 0.16);
  ctx.lineTo(cx, H * 0.36);
  ctx.lineTo(cx - 30, H * 0.16);
  ctx.closePath();
  ctx.fill();

  // Shirt collar fold shadows & center button placket
  ctx.strokeStyle = 'rgba(70, 56, 44, 0.32)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, H * 0.04);
  ctx.lineTo(cx, H * 0.35);
  ctx.stroke();

  // Classic Western neckerchief / bolo knot accent at throat
  ctx.fillStyle = '#a84b36';
  ctx.beginPath();
  ctx.moveTo(cx - 24, H * 0.02);
  ctx.lineTo(cx + 24, H * 0.02);
  ctx.lineTo(cx, H * 0.17);
  ctx.closePath();
  ctx.fill();

  // 2. Tailored Western vest / coat lapels & button placket
  ctx.fillStyle = 'rgba(38, 30, 24, 0.16)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + s * 48, 0);
    ctx.lineTo(cx + s * 78, H * 0.06);
    ctx.lineTo(cx + s * 56, H * 0.36);
    ctx.lineTo(cx + s * 4, H * 0.38);
    ctx.lineTo(cx + s * 30, H * 0.16);
    ctx.closePath();
    ctx.fill();
  }
  // Vertical vest placket seam + 4 brass waistcoat buttons
  ctx.strokeStyle = 'rgba(30, 22, 16, 0.42)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, H * 0.36);
  ctx.lineTo(cx, H * 0.84);
  ctx.stroke();
  for (let b = 0; b < 4; b++) {
    const by = H * (0.43 + b * 0.1);
    ctx.fillStyle = '#d6b268';
    ctx.beginPath();
    ctx.arc(cx - 6, by, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(55, 38, 20, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Twin waistcoat pockets & curved golden pocket-watch chain
  ctx.strokeStyle = 'rgba(40, 30, 22, 0.48)';
  ctx.lineWidth = 3.2;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + s * 26, H * 0.67);
    ctx.lineTo(cx + s * 72, H * 0.69);
    ctx.stroke();
  }
  ctx.strokeStyle = '#d4af62';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx - 5, H * 0.56);
  ctx.quadraticCurveTo(cx + 24, H * 0.66, cx + 52, H * 0.67);
  ctx.stroke();

  // Vertical coat side-panel seams & subtle back yoke
  ctx.strokeStyle = 'rgba(35, 28, 22, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.19);
  ctx.lineTo(cx - 88, H * 0.19);
  ctx.moveTo(cx + 88, H * 0.19);
  ctx.lineTo(W, H * 0.19);
  ctx.stroke();

  // 3. Weathered dark leather gunbelt + gleaming brass belt buckle at waist
  ctx.fillStyle = '#362318';
  ctx.fillRect(0, H * 0.84, W, H * 0.11);
  ctx.fillStyle = 'rgba(255, 220, 180, 0.16)';
  ctx.fillRect(0, H * 0.845, W, 3);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, H * 0.935, W, 4);
  // Brass buckle frame
  ctx.fillStyle = '#d8b058';
  ctx.fillRect(cx - 24, H * 0.835, 48, H * 0.12);
  ctx.fillStyle = '#362318';
  ctx.fillRect(cx - 15, H * 0.86, 30, H * 0.07);
  ctx.fillStyle = '#e8c878';
  ctx.fillRect(cx - 4, H * 0.855, 6, H * 0.08);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSculptedPelvisGeo(): THREE.BufferGeometry {
  const geo = createLatheProfile(
    [
      [0.004, -0.09],
      [0.145, -0.08],
      [0.185, -0.02],
      [0.192, 0.05],
      [0.178, 0.11],
      [0.004, 0.12],
    ],
    20
  );
  geo.scale(1.16, 1.0, 0.78);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedThighGeo(): THREE.BufferGeometry {
  // Hip-pivoted contoured trouser thigh (y = 0 at hip joint -> y = -0.44 at knee joint)
  const geo = createLatheProfile(
    [
      [0.004, -0.455],
      [0.062, -0.44],
      [0.074, -0.40],
      [0.082, -0.32],
      [0.095, -0.20],
      [0.105, -0.08],
      [0.098, 0.0],
      [0.072, 0.045],
      [0.004, 0.06],
    ],
    18
  );
  // Add subtle realistic quadriceps / hamstring profile along -Z (forward) and +Z (back)
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp(-y / 0.44, 0, 1);
    const bulge = Math.sin(t * Math.PI);
    const zShift = z < 0 ? -bulge * 0.014 : bulge * 0.011;
    pos.setXYZ(i, x * 0.96, y, z * 1.08 + zShift);
  }
  geo.computeVertexNormals();
  return geo;
}

function createSculptedShinBootGeo(): THREE.BufferGeometry {
  // Knee-pivoted lower trouser cuff, muscular calf, leather boot shaft, forward toe (-Z) & cowboy heel (+Z)
  const parts: THREE.BufferGeometry[] = [];

  const calfShaft = createLatheProfile(
    [
      [0.004, -0.445],
      [0.06, -0.44],
      [0.058, -0.37],
      [0.056, -0.31],
      [0.066, -0.23],
      [0.078, -0.14],
      [0.074, -0.05],
      [0.068, 0.01],
      [0.048, 0.045],
      [0.004, 0.055],
    ],
    16
  );
  // Realistic rear calf muscle curve (+Z is backward, -Z is forward)
  const cPos = calfShaft.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i);
    const y = cPos.getY(i);
    const z = cPos.getZ(i);
    const t = THREE.MathUtils.clamp(-y / 0.42, 0, 1);
    const calfBulge = Math.sin(THREE.MathUtils.clamp((t - 0.1) / 0.65, 0, 1) * Math.PI);
    const backCurve = z > 0 ? calfBulge * 0.022 : -calfBulge * 0.004;
    cPos.setXYZ(i, x * 0.94, y, z * 1.05 + backCurve);
  }
  calfShaft.computeVertexNormals();
  parts.push(calfShaft);

  // Forward-pointing sculpted Western boot vamp & rounded toe (-Z forward!)
  const vamp = new THREE.CapsuleGeometry(0.044, 0.115, 6, 12);
  vamp.rotateX(Math.PI / 2);
  vamp.scale(1.02, 0.72, 1.05);
  vamp.translate(0, -0.426, -0.072);
  parts.push(vamp);

  // Flat boot sole under forefoot
  const sole = new THREE.BoxGeometry(0.088, 0.018, 0.155);
  sole.translate(0, -0.452, -0.075);
  parts.push(sole);

  // Raised Western cowboy heel block (+Z rear)
  const heel = new THREE.BoxGeometry(0.074, 0.046, 0.066);
  heel.translate(0, -0.438, 0.028);
  parts.push(heel);

  const normalized = parts.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g.clone();
    ni.computeVertexNormals();
    // Ensure consistent attributes for mergeGeometries
    for (const key of Object.keys(ni.attributes)) {
      if (key !== 'position' && key !== 'normal') {
        ni.deleteAttribute(key);
      }
    }
    return ni;
  });
  const merged = mergeGeometries(normalized, false);
  for (const g of parts) g.dispose();
  for (const g of normalized) g.dispose();
  if (!merged) return calfShaft;
  merged.computeVertexNormals();
  return merged;
}

export class FrontierNpcSystem {
  private scene: THREE.Scene;
  private actors: NpcActor[] = [];
  private crowd: CrowdCitizen[] = [];
  private districts: TownDistrict[] = [];
  private stationZones: StationPlatformZone[] = [];
  private shopZones: IndoorZone[] = [];
  private benchOccupied: Map<string, boolean> = new Map();

  // High-performance batched InstancedMesh crowd (Town residents + Rail Station passengers in 10 draw calls with articulated knees & boots!)
  private crowdTorsoInst!: THREE.InstancedMesh;
  private crowdPelvisInst!: THREE.InstancedMesh;
  private crowdHeadInst!: THREE.InstancedMesh;
  private crowdHatInst!: THREE.InstancedMesh;
  private crowdThighLInst!: THREE.InstancedMesh;
  private crowdThighRInst!: THREE.InstancedMesh;
  private crowdShinLInst!: THREE.InstancedMesh;
  private crowdShinRInst!: THREE.InstancedMesh;
  private crowdArmLInst!: THREE.InstancedMesh;
  private crowdArmRInst!: THREE.InstancedMesh;
  private crowdInsts: THREE.InstancedMesh[] = [];
  private sharedTextures: THREE.Texture[] = [];
  private faceTextures: Record<FaceTextureVariant, THREE.CanvasTexture | null> = {
    rugged: null,
    mustache: null,
    clean: null,
    weathered: null,
  };
  private torsoTexture: THREE.CanvasTexture | null = null;
  private dummy = new THREE.Object3D();
  private tmpPos = { x: 0, z: 0 };
  private tmpSlide = { x: 0, z: 0 };
  private crowdFrameCounter = 0;
  private districtCullSpheres: { cx: number; cy: number; cz: number; rad: number }[] = [];
  private defaultTranscriptSections: ParsedNpcTranscriptSection[] = [];
  private dynamicInteractions: DynamicNpcInteractionFile[] = [];
  private punchResult: NpcPunchResult = {
    hit: false,
    hitPos: new THREE.Vector3(),
    knockedOut: false,
    invincibleHit: false,
    npcName: '',
  };
  private nearbyOptionsScratch: { id: string; label: string; kind: string }[] = [];
  private nearbyPromptScratch: {
    npcId: string;
    npcName: string;
    roleLabel: string;
    personality: NpcPersonality;
    options: { id: string; label: string; kind: string }[];
  } = {
    npcId: '',
    npcName: '',
    roleLabel: '',
    personality: 'friendly',
    options: [],
  };
  private radarDotsCache: NpcRadarDot[] = [];
  private lastGunshotAge = 999;
  private lastWeather: WeatherType = 'clear';
  private updateResult = { playPianoNote: false, nearPianist: false };

  activeNpcId: string | null = null;
  private customReplyText: string | null = null;
  private pianoNoteTimer = 0;

  constructor(scene: THREE.Scene, stationZones: StationPlatformZone[] = [], indoorZones: IndoorZone[] = []) {
    this.scene = scene;
    this.stationZones = stationZones;
    this.shopZones = indoorZones;
    // Pre-seed default dynamic interactions + embedded captions from assets/NPC's/ (overridden live by /api/npc-interactions!)
    this.defaultTranscriptSections = parseNpcInteractionsTranscript(DEFAULT_NPC_INTERACTIONS_TEXT);
    this.dynamicInteractions = [
      parseNpcInteractionFilename(
        'Interaction-wheresthenearestgunstore.wav',
        "./assets/NPC's/Interaction-wheresthenearestgunstore.wav",
        this.defaultTranscriptSections
      ),
      parseNpcInteractionFilename(
        'Interaction-onesingletrainticket.wav',
        "./assets/NPC's/Interaction-onesingletrainticket.wav",
        this.defaultTranscriptSections
      ),
    ];
    // Generate shared procedural Canvas textures (expressive frontier faces & detailed Western vests/belts) once and dispose cleanly!
    const variants: FaceTextureVariant[] = ['rugged', 'mustache', 'clean', 'weathered'];
    for (const v of variants) {
      const ft = createFrontierFaceTexture(v);
      this.faceTextures[v] = ft;
      if (ft) this.sharedTextures.push(ft);
    }
    this.torsoTexture = createFrontierTorsoTexture();
    if (this.torsoTexture) this.sharedTextures.push(this.torsoTexture);
    // Use YXZ Euler order so yaw (heading) applies BEFORE leg stride / knee bend / fall pitch!
    this.dummy.rotation.order = 'YXZ';
    const shiftDef = (def: NpcDefinition): NpcDefinition => {
      if (def.worldCoords) {
        return { ...def };
      }
      let dx = 0;
      let dz = 0;
      if (def.roleLabel.includes('Copper') || def.roleLabel.includes('Pine Ridge')) {
        [dx, dz] = REGION_SHIFT.copper_wells;
      } else if (
        def.roleLabel.includes('Silver Spur') ||
        def.roleLabel.includes('El Sol') ||
        def.roleLabel.includes('Barbería')
      ) {
        [dx, dz] = REGION_SHIFT.silver_spur;
      } else if (def.roleLabel.includes('Ironwood')) {
        [dx, dz] = REGION_SHIFT.ironwood_depot;
      }
      let rumorWaypoint = def.rumorWaypoint;
      if (rumorWaypoint) {
        if (rumorWaypoint.label.includes('Copper Wells')) {
          rumorWaypoint = {
            ...rumorWaypoint,
            x: rumorWaypoint.x + REGION_SHIFT.copper_wells[0],
            z: rumorWaypoint.z + REGION_SHIFT.copper_wells[1],
          };
        } else if (rumorWaypoint.label.includes('Silver Spur')) {
          rumorWaypoint = {
            ...rumorWaypoint,
            x: rumorWaypoint.x + REGION_SHIFT.silver_spur[0],
            z: rumorWaypoint.z + REGION_SHIFT.silver_spur[1],
          };
        } else if (rumorWaypoint.label.includes('Ironwood')) {
          rumorWaypoint = {
            ...rumorWaypoint,
            x: rumorWaypoint.x + REGION_SHIFT.ironwood_depot[0],
            z: rumorWaypoint.z + REGION_SHIFT.ironwood_depot[1],
          };
        }
      }
      return {
        ...def,
        x: def.x + dx,
        z: def.z + dz,
        patrolPoints: def.patrolPoints?.map(([px, pz]) => [px + dx, pz + dz] as [number, number]),
        rumorWaypoint,
      };
    };
    for (const def of HERO_NPCS) {
      this.actors.push(this.createActor(shiftDef(def)));
    }

    // Spawn a dedicated interactive Station Conductor right beside the Ticket Hall on ALL 4 railway station platforms!
    const conductorMeta: { match: string; id: string; name: string; rumor: string }[] = [
      {
        match: 'Drybone',
        id: 'npc_conductor_drybone',
        name: 'Conductor Emmett Vance',
        rumor: 'Drybone Gunsmith and Drybone General Store are just west along Main Street.',
      },
      {
        match: 'Copper',
        id: 'npc_conductor_copper',
        name: 'Conductor Owen Briggs',
        rumor: 'Watch our gantry cranes load fresh pine logs straight into the express timber carriages right here!',
      },
      {
        match: 'Silver',
        id: 'npc_conductor_silver',
        name: 'Conductor Rafael Morales',
        rumor: 'Silver Spur Gunsmith and Don Carlos’s Barber & Bathhouse sit just north of the station plaza.',
      },
      {
        match: 'Ironwood',
        id: 'npc_conductor_ironwood',
        name: 'Conductor Arthur Finch',
        rumor: 'Ironwood Town sits right up the connector road north of the platform—visit General Provisions or the Livery Stable!',
      },
    ];
    for (let zi = 0; zi < this.stationZones.length; zi++) {
      const zone = this.stationZones[zi];
      const meta =
        conductorMeta.find((m) => zone.stationName.includes(m.match)) ?? {
          match: zone.stationName,
          id: `npc_conductor_${zi}`,
          name: `Conductor Thomas Reed`,
          rumor: 'Both express trains halt at all four frontier depots on a continuous loop.',
        };
      // Stand cleanly on the +1 platform right in front of the Station Ticket Hall (localZ = -6, clear of bz=-12 & bz=0 benches, well back from tracks!)
      const lx = zone.platCenterX + 1.45;
      const lz = -6.0;
      const wx = zone.cx + lx * zone.cosR + lz * zone.sinR;
      const wz = zone.cz - lx * zone.sinR + lz * zone.cosR;
      // Face inward (-localX) toward the open platform promenade
      const faceX = -zone.cosR;
      const faceZ = zone.sinR;
      const heading = Math.atan2(-faceX, -faceZ);
      this.actors.push(
        this.createActor({
          id: meta.id,
          name: meta.name,
          roleLabel: `Station Conductor · ${zone.stationName}`,
          role: 'conductor',
          worldCoords: true,
          x: wx,
          z: wz,
          fixedY: zone.deckY,
          heading,
          coatColor: '#1e2736',
          shirtColor: '#ebe4d6',
          hatColor: '#161d29',
          greeting: `All aboard at ${zone.stationName}! Pick up a $12 Frontier Rail Ticket right here, then press [E] beside Passenger Coach #4 whenever the express halts.`,
          rumor: meta.rumor,
        })
      );
    }

    this.buildTownCrowds();
  }

  setShopZones(zones: IndoorZone[]) {
    this.shopZones = zones;
  }

  setDynamicInteractions(files: DynamicNpcInteractionFile[]) {
    if (!files || files.length === 0) return;
    const seen = new Set<string>();
    const next: DynamicNpcInteractionFile[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f || !f.id || seen.has(f.id)) continue;
      seen.add(f.id);
      if (!f.captions || f.captions.length === 0) {
        const compact = f.filename.replace(/\.[^.]+$/, '').replace(/^(?:interaction|npc|voice|line)[-_\s]+/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const fallbackSec = matchTranscriptSection(compact, this.defaultTranscriptSections);
        if (fallbackSec && fallbackSec.lines.length > 0) {
          next.push({ ...f, captions: fallbackSec.lines.map((l) => ({ ...l })) });
          continue;
        }
      }
      next.push(f);
    }
    if (next.length > 0) {
      this.dynamicInteractions = next;
    }
  }

  private resolveTargetLocation(
    targetKey: string | undefined,
    fromX: number,
    fromZ: number,
    preferFar = false
  ): { x: number; z: number; label: string; town: string; keeper?: string } {
    const pickBest = (
      candidates: readonly { x: number; z: number; label: string; town: string; keeper?: string }[]
    ) => {
      let best = candidates[0];
      let bestScore = preferFar ? -Infinity : Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const d = Math.hypot(c.x - fromX, c.z - fromZ);
        if (preferFar) {
          // For quests, prefer a destination 180m..1800m away so it's a fun frontier ride!
          const score = d >= 180 ? -Math.abs(d - 650) : -2000 + d;
          if (score > bestScore) {
            bestScore = score;
            best = c;
          }
        } else if (d < bestScore) {
          bestScore = d;
          best = c;
        }
      }
      return best;
    };

    switch (targetKey) {
      case 'gunstore':
        return pickBest([
          { x: 99, z: 6, label: 'Drybone Gunsmith', town: 'Drybone Gulch', keeper: 'Harlan Colt' },
          { x: 1121, z: 930, label: 'Silver Spur Gunsmith', town: 'Silver Spur', keeper: 'Hector Navarro' },
        ]);
      case 'generalstore':
        return pickBest([
          { x: 132, z: -55, label: 'Drybone General Store', town: 'Drybone Gulch', keeper: 'Ezekiel Boone' },
          { x: -1042, z: -768, label: 'Copper Wells General Provisions', town: 'Copper Wells', keeper: 'Mabel Mercer' },
          { x: 1546, z: -1567, label: 'Ironwood General Provisions', town: 'Ironwood Town', keeper: 'Gideon Hart' },
        ]);
      case 'stable':
        return pickBest([
          { x: -1042, z: -711, label: 'Copper Wells Livery Stable', town: 'Copper Wells', keeper: 'Caleb Bridger' },
          { x: 1450, z: -1517, label: 'Ironwood Livery Stable', town: 'Ironwood Town', keeper: 'Tessa Kincaid' },
        ]);
      case 'barber':
        return {
          x: 1081,
          z: 968,
          label: 'Silver Spur Barber & Bathhouse',
          town: 'Silver Spur',
          keeper: 'Don Carlos',
        };
      case 'station': {
        if (this.stationZones.length > 0) {
          const list = this.stationZones.map((st) => ({
            x: st.cx,
            z: st.cz,
            label: st.stationName,
            town: st.stationName,
          }));
          return pickBest(list);
        }
        return { x: 248, z: -35, label: 'Drybone Gulch Station', town: 'Drybone Gulch' };
      }
      case 'saloon':
        return pickBest([
          { x: 107, z: -31, label: 'Red Mesa Saloon', town: 'Drybone Gulch' },
          { x: -1067, z: -749, label: 'Copperhead Tavern', town: 'Copper Wells' },
          { x: 1112, z: 949, label: 'El Sol Cantina', town: 'Silver Spur' },
          { x: 1455, z: -1548, label: 'Ironwood Hotel & Saloon', town: 'Ironwood Town' },
        ]);
      case 'lumberyard': {
        const cwSt = this.stationZones.find((st) => st.stationName.includes('Copper'));
        if (cwSt) return { x: cwSt.cx, z: cwSt.cz, label: cwSt.stationName, town: 'Copper Wells' };
        return { x: -1060, z: -1010, label: 'Copper Wells Lumberyard', town: 'Copper Wells' };
      }
      case 'drybone':
        return { x: 115, z: -35, label: 'Drybone Gulch', town: 'Drybone Gulch' };
      case 'copperwells':
        return { x: -1060, z: -750, label: 'Copper Wells', town: 'Copper Wells' };
      case 'silverspur':
        return { x: 1100, z: 950, label: 'Silver Spur', town: 'Silver Spur' };
      case 'ironwood':
        return { x: 1520, z: -1542, label: 'Ironwood Town', town: 'Ironwood Town' };
      case 'mesa':
        return { x: 980, z: -800, label: 'Redrock Canyon Mesa', town: 'Redrock Canyon' };
      case 'river':
        return { x: -450, z: 440, label: 'Hollow Creek Bridge', town: 'Hollow Creek' };
      case 'cinder':
        return { x: -1380, z: 1100, label: 'Cinder Ridge Overlook', town: 'Cinder Ridge' };
      default:
        return pickBest([
          { x: -1380, z: 1100, label: 'Cinder Ridge Outlaw Camp', town: 'Cinder Ridge' },
          { x: 980, z: -800, label: 'Redrock Canyon Rim', town: 'Redrock Canyon' },
          { x: -450, z: 440, label: 'Hollow Creek Crossing', town: 'Hollow Creek' },
          { x: 1520, z: -1542, label: 'Ironwood Town', town: 'Ironwood Town' },
          { x: -1060, z: -750, label: 'Copper Wells', town: 'Copper Wells' },
          { x: 1100, z: 950, label: 'Silver Spur', town: 'Silver Spur' },
        ]);
    }
  }

  private pushNearbyOpt(count: number, id: string, label: string, kind: string): number {
    let slot = this.nearbyOptionsScratch[count];
    if (!slot) {
      slot = { id, label, kind };
      this.nearbyOptionsScratch[count] = slot;
    } else {
      slot.id = id;
      slot.label = label;
      slot.kind = kind;
    }
    return count + 1;
  }

  /**
   * Zero-allocation RDR2-style in-range NPC option provider: returns the closest living NPC
   * and their live selectable options list so [X]/[Up/Down] + [E] execute immediately without a popup modal!
   */
  getNearbyNpcOptions(
    px: number,
    pz: number,
    maxDist = 4.8
  ): {
    npcId: string;
    npcName: string;
    roleLabel: string;
    personality: NpcPersonality;
    options: { id: string; label: string; kind: string }[];
  } | null {
    let bestHero: NpcActor | null = null;
    let bestD = maxDist;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive || a.fleeTimer > 0) continue;
      const d = Math.hypot(px - a.position.x, pz - a.position.z);
      if (d < bestD) {
        bestD = d;
        bestHero = a;
      }
    }

    let optCount = 0;
    if (bestHero) {
      const def = bestHero.def;
      if (def.role === 'conductor') {
        optCount = this.pushNearbyOpt(optCount, 'buy_ticket', 'Buy Train Ticket ($12)', 'ticket');
        optCount = this.pushNearbyOpt(optCount, 'greet', 'Greet', 'chat');
        for (let k = 0; k < this.dynamicInteractions.length; k++) {
          const dyn = this.dynamicInteractions[k];
          // Ticket audio/captions are integrated directly into 'buy_ticket' so it isn't listed twice!
          if (/ticket/.test(dyn.id)) continue;
          if (dyn.roleFilter === 'shopkeeper') continue;
          optCount = this.pushNearbyOpt(optCount, dyn.id, dyn.label, dyn.actionKind);
        }
      } else if (def.shopKind && def.shopName) {
        optCount = this.pushNearbyOpt(optCount, 'open_shop', `Enter ${def.shopName}`, 'shop');
        optCount = this.pushNearbyOpt(optCount, 'greet', 'Greet', 'chat');
        for (let k = 0; k < this.dynamicInteractions.length; k++) {
          const dyn = this.dynamicInteractions[k];
          if (dyn.roleFilter === 'conductor') continue;
          if (def.shopKind === 'gunsmith' && dyn.targetKey === 'gunstore') continue;
          optCount = this.pushNearbyOpt(optCount, dyn.id, dyn.label, dyn.actionKind);
        }
      } else if (def.role === 'dealer') {
        optCount = this.pushNearbyOpt(optCount, 'poker', 'Sit at Poker Table', 'poker');
        optCount = this.pushNearbyOpt(optCount, 'greet', 'Greet', 'chat');
      } else {
        for (let k = 0; k < this.dynamicInteractions.length; k++) {
          const dyn = this.dynamicInteractions[k];
          if (dyn.roleFilter === 'conductor' || dyn.roleFilter === 'shopkeeper') continue;
          optCount = this.pushNearbyOpt(optCount, dyn.id, dyn.label, dyn.actionKind);
        }
        optCount = this.pushNearbyOpt(optCount, 'greet', 'Greet', 'chat');
        optCount = this.pushNearbyOpt(optCount, 'rumor', 'Frontier Rumors', 'waypoint');
      }
      this.nearbyOptionsScratch.length = optCount;
      this.nearbyPromptScratch.npcId = def.id;
      this.nearbyPromptScratch.npcName = def.name;
      this.nearbyPromptScratch.roleLabel = def.roleLabel;
      this.nearbyPromptScratch.personality = bestHero.personality;
      this.nearbyPromptScratch.options = this.nearbyOptionsScratch;
      return this.nearbyPromptScratch;
    }

    let bestCrowd: CrowdCitizen | null = null;
    let bestCD = Math.min(3.8, maxDist);
    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      if (!c.alive || c.state === 'flee' || c.state === 'station_aboard') continue;
      const d = Math.hypot(px - c.x, pz - c.z);
      if (d < bestCD) {
        bestCD = d;
        bestCrowd = c;
      }
    }
    if (!bestCrowd) return null;

    for (let k = 0; k < this.dynamicInteractions.length; k++) {
      const dyn = this.dynamicInteractions[k];
      if (dyn.roleFilter === 'conductor' || dyn.roleFilter === 'shopkeeper') continue;
      optCount = this.pushNearbyOpt(optCount, dyn.id, dyn.label, dyn.actionKind);
    }
    optCount = this.pushNearbyOpt(optCount, 'greet', 'Greet', 'chat');
    optCount = this.pushNearbyOpt(optCount, 'rumor', 'Frontier Rumors', 'waypoint');
    this.nearbyOptionsScratch.length = optCount;

    const activity =
      bestCrowd.state === 'station_sit'
        ? 'Station Passenger'
        : bestCrowd.state === 'station_wait' || bestCrowd.state === 'station_stroll'
        ? 'Rail Traveler'
        : 'Townsfolk';
    this.nearbyPromptScratch.npcId = bestCrowd.id;
    this.nearbyPromptScratch.npcName = bestCrowd.name;
    this.nearbyPromptScratch.roleLabel = `${activity} · ${bestCrowd.townName}`;
    this.nearbyPromptScratch.personality = bestCrowd.personality;
    this.nearbyPromptScratch.options = this.nearbyOptionsScratch;
    return this.nearbyPromptScratch;
  }

  /**
   * Immediately executes a pre-selected live NPC interaction option when [E] is pressed!
   * Triggers natural face-toward-player & nod/wave animation and returns voice audio, waypoint, quest, or shop action.
   */
  executeNearbyOption(
    npcId: string,
    optionId: string,
    px: number,
    pz: number
  ): NpcDirectInteractionResult | null {
    const actor = this.actors.find((a) => a.def.id === npcId) ?? null;
    const citizen = actor ? null : this.crowd.find((c) => c.id === npcId) ?? null;
    if (!actor && !citizen) return null;

    const speaker = actor ? actor.def.name : citizen!.name;
    const personality: NpcPersonality = actor ? actor.personality : citizen!.personality;
    const npcX = actor ? actor.position.x : citizen!.x;
    const npcZ = actor ? actor.position.z : citizen!.z;

    // Trigger natural brief turn-to-face + nod/gesture while replying!
    if (actor) {
      actor.interactTimer = 3.4;
    } else if (citizen) {
      citizen.interactTimer = 3.4;
      citizen.pauseTimer = Math.max(citizen.pauseTimer, 2.2);
    }

    const resolveCaptions = (raw?: readonly NpcCaptionLine[]): NpcCaptionLine[] | undefined => {
      if (!raw || raw.length === 0) return undefined;
      // Preserve exact verbatim speaker names (Player, NPC, Conductor) and exact text/tone from NPC Interactions.txt!
      return raw.map((line) => (line.tone ? { speaker: line.speaker, text: line.text, tone: line.tone } : { speaker: line.speaker, text: line.text }));
    };

    if (optionId === 'buy_ticket' && actor && actor.def.role === 'conductor') {
      const ticketDyn = this.dynamicInteractions.find((d) => d.roleFilter === 'conductor' || /ticket/.test(d.id));
      const fallbackTicketSec = matchTranscriptSection('onesingletrainticket', this.defaultTranscriptSections);
      const captions = resolveCaptions(
        ticketDyn?.captions && ticketDyn.captions.length > 0 ? ticketDyn.captions : fallbackTicketSec?.lines
      );
      const replyLine = captions?.find((l) => l.speaker === 'Conductor')?.text ?? 'Enjoy your ride';
      return {
        speaker: 'Conductor',
        replyText: replyLine,
        audioUrl: ticketDyn?.url ?? "./assets/NPC's/Interaction-onesingletrainticket.wav",
        captions,
        buyTicketPrice: 12,
      };
    }
    if (optionId === 'open_shop' && actor && actor.def.shopKind && actor.def.shopName) {
      return {
        speaker,
        replyText: actor.def.greeting,
        openShop: { shopKind: actor.def.shopKind, shopName: actor.def.shopName },
      };
    }
    if (optionId === 'poker' && actor && (actor.def.role === 'dealer' || actor.def.role === 'pianist')) {
      return {
        speaker,
        replyText: `Pull up a chair, Silas—fresh deck on the green felt!`,
        openPoker: true,
      };
    }
    if (optionId === 'greet') {
      if (actor) {
        return { speaker, replyText: actor.def.greeting };
      }
      const lines = PERSONALITY_GREETINGS[personality];
      const idx = Math.abs(Math.floor(px * 3 + pz * 7)) % lines.length;
      return { speaker, replyText: lines[idx] };
    }
    if (optionId === 'rumor') {
      if (actor) {
        return {
          speaker,
          replyText: actor.def.rumor,
          waypoint: actor.def.rumorWaypoint,
        };
      }
      const spot = this.resolveTargetLocation(undefined, npcX, npcZ, true);
      const dir = compassDirectionTo(npcX, npcZ, spot.x, spot.z);
      return {
        speaker,
        replyText: `Word around ${citizen!.townName} is there’s plenty of frontier action ${dir} near ${spot.label}. Marked it on your map!`,
        waypoint: { x: spot.x, z: spot.z, label: spot.label },
      };
    }

    // Dynamic filename-driven interaction from assets/NPC's/!
    const dyn = this.dynamicInteractions.find((d) => d.id === optionId);
    if (!dyn) return null;
    const fallbackSec =
      !dyn.captions || dyn.captions.length === 0
        ? matchTranscriptSection(
            dyn.filename.replace(/\.[^.]+$/, '').replace(/^(?:interaction|npc|voice|line)[-_\s]+/i, '').toLowerCase().replace(/[^a-z0-9]/g, ''),
            this.defaultTranscriptSections
          )
        : undefined;
    const dynCaptions = resolveCaptions(
      dyn.captions && dyn.captions.length > 0 ? dyn.captions : fallbackSec?.lines
    );

    if (dyn.actionKind === 'waypoint') {
      if (dyn.targetKey === 'gunstore') {
        const gunRes = buildGunStoreDirections(px, pz, personality);
        const replyLine =
          dynCaptions?.find((l) => l.speaker !== 'Player' && l.speaker !== 'Silas')?.text ??
          gunRes.text.replace(/^[“"]|[”"]$/g, '');
        return {
          speaker: dynCaptions ? 'NPC' : speaker,
          replyText: replyLine,
          audioUrl: dyn.url,
          captions: dynCaptions,
          waypoint: gunRes.waypoint,
        };
      }
      const loc = this.resolveTargetLocation(dyn.targetKey, px, pz, false);
      const dir = compassDirectionTo(px, pz, loc.x, loc.z);
      const locPhrase =
        dir === 'just down the street' ? `just down the street in ${loc.town}` : `${dir} over in ${loc.town}`;
      let replyText: string;
      switch (personality) {
        case 'gruff':
          replyText = `Hmph. ${loc.label} is ${locPhrase}. Marked it on your map—now ride on.`;
          break;
        case 'nervous':
          replyText = `Oh! Looking for ${loc.label}? It’s ${locPhrase}—here, I marked it for ya!`;
          break;
        case 'cheerful':
          replyText = `Happy to help, partner! ${loc.label} is ${locPhrase}—I marked it right on your map!`;
          break;
        case 'stoic':
          replyText = `${loc.label}. ${locPhrase}. I have marked the way.`;
          break;
        case 'rowdy':
          replyText = `Ha! Head ${locPhrase} to ${loc.label}—can’t miss it! Marked it on your map!`;
          break;
        default:
          replyText = `Sure thing, friend! Head ${locPhrase} to find ${loc.label}. I’ve marked it on your map!`;
          break;
      }
      return {
        speaker: dynCaptions ? (dynCaptions.find((l) => l.speaker !== 'Player')?.speaker ?? speaker) : speaker,
        replyText: dynCaptions?.find((l) => l.speaker !== 'Player' && l.speaker !== 'Silas')?.text ?? replyText,
        audioUrl: dyn.url,
        captions: dynCaptions,
        waypoint: { x: loc.x, z: loc.z, label: loc.label },
      };
    }

    if (dyn.actionKind === 'quest') {
      const loc = this.resolveTargetLocation(dyn.targetKey, px, pz, !dyn.targetKey);
      let hash = 0;
      for (let i = 0; i < dyn.id.length; i++) hash = (hash * 31 + dyn.id.charCodeAt(i)) | 0;
      const reward = 35 + (Math.abs(hash) % 11) * 5; // $35 .. $85
      const title = dyn.questTitle ?? dyn.label.replace(/^Quest:\s*/i, '');
      const dir = compassDirectionTo(px, pz, loc.x, loc.z);
      const detail = `Ride ${dir} to ${loc.label} (${loc.town}) to investigate "${title}" for ${speaker}.`;
      const startQuest: SideQuestState = {
        id: `${dyn.id}_${Math.abs(hash) % 997}`,
        title,
        detail,
        targetX: loc.x,
        targetZ: loc.z,
        targetLabel: loc.label,
        reward,
        completed: false,
      };
      const replyText =
        personality === 'gruff'
          ? `Got a job for a steady rider—"${title}". Ride ${dir} to ${loc.label}. $${reward} waiting when you clear it.`
          : personality === 'nervous'
          ? `Thank goodness you asked! Please check on "${title}" ${dir} at ${loc.label}—I’ll pay $${reward}!`
          : `I need a capable hand for "${title}" ${dir} near ${loc.label}. Reach the site and $${reward} is yours!`;
      return {
        speaker: dynCaptions ? (dynCaptions.find((l) => l.speaker !== 'Player')?.speaker ?? speaker) : speaker,
        replyText: dynCaptions?.find((l) => l.speaker !== 'Player' && l.speaker !== 'Silas')?.text ?? replyText,
        audioUrl: dyn.url,
        captions: dynCaptions,
        waypoint: { x: loc.x, z: loc.z, label: loc.label },
        startQuest,
      };
    }

    // General voice chat interaction
    const chatLines = PERSONALITY_GREETINGS[personality];
    const pick = Math.abs(Math.floor(px + pz) + dyn.id.length) % chatLines.length;
    return {
      speaker: dynCaptions ? (dynCaptions.find((l) => l.speaker !== 'Player')?.speaker ?? speaker) : speaker,
      replyText: dynCaptions?.find((l) => l.speaker !== 'Player' && l.speaker !== 'Silas')?.text ?? chatLines[pick],
      audioUrl: dyn.url,
      captions: dynCaptions,
    };
  }

  isPointInProtectedShop(x: number, z: number): boolean {
    if (this.shopZones.length > 0 && getShopZoneAt(x, z, this.shopZones) !== null) {
      return true;
    }
    for (let i = 0; i < this.actors.length; i++) {
      const d = this.actors[i].def;
      if (d.shopKind && d.shopCenterX !== undefined && d.shopCenterZ !== undefined) {
        if (Math.abs(x - d.shopCenterX) <= 6.5 && Math.abs(z - d.shopCenterZ) <= 6.5) {
          return true;
        }
      }
    }
    return false;
  }

  private isActorInvincible(a: NpcActor): boolean {
    if (a.def.shopKind) return true;
    if (a.def.role === 'conductor') return true;
    return this.isPointInProtectedShop(a.position.x, a.position.z);
  }

  private isOnRailTrack(x: number, z: number): boolean {
    for (let i = 0; i < RAIL_GUARD_SEGMENTS.length; i++) {
      const seg = RAIL_GUARD_SEGMENTS[i];
      const dSq = distToSegmentSq(x, z, seg[0], seg[1], seg[2], seg[3]);
      if (dSq < seg[4] * seg[4]) return true;
    }
    for (let i = 0; i < this.stationZones.length; i++) {
      const zone = this.stationZones[i];
      const dx = x - zone.cx;
      const dz = z - zone.cz;
      const lx = dx * zone.cosR - dz * zone.sinR;
      const lz = dx * zone.sinR + dz * zone.cosR;
      if (Math.abs(lz) <= zone.halfLen + 18 && Math.abs(lx) < zone.platCenterX - zone.platHalfW + 0.45) {
        return true;
      }
    }
    return false;
  }

  private isOnStationRampSafe(zone: StationPlatformZone, side: -1 | 1, wx: number, wz: number): boolean {
    const dx = wx - zone.cx;
    const dz = wz - zone.cz;
    const lx = dx * zone.cosR - dz * zone.sinR;
    const lz = dx * zone.sinR + dz * zone.cosR;
    const sideLx = side * lx;
    return (
      Math.abs(lz) <= zone.halfLen + 11.5 &&
      sideLx >= zone.platCenterX - zone.platHalfW + 0.65 &&
      sideLx <= zone.platCenterX + zone.platHalfW + 0.85
    );
  }

  private triggerStationFlee(c: CrowdCitizen, originX: number, originZ: number, duration: number) {
    if (c.benchIdx >= 0) {
      this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
      c.benchSeat = null;
      c.benchIdx = -1;
    }
    c.fleeShotX = originX;
    c.fleeShotZ = originZ;
    const zone = this.stationZones[c.stationZoneIdx];
    if (zone) {
      const zdx = c.x - zone.cx;
      const zdz = c.z - zone.cz;
      const cLx = zdx * zone.cosR - zdz * zone.sinR;
      const cLz = zdx * zone.sinR + zdz * zone.cosR;
      const shotLz = (originX - zone.cx) * zone.sinR + (originZ - zone.cz) * zone.cosR;
      let fleeSign: -1 | 1 = cLz >= shotLz ? 1 : -1;
      // If fleeing toward an end that the gunshot is right beside, reverse to the safer opposite end!
      if (fleeSign > 0 && cLz > zone.halfLen - 8 && shotLz > zone.halfLen - 16) {
        fleeSign = -1;
      } else if (fleeSign < 0 && cLz < -(zone.halfLen - 8) && shotLz < -(zone.halfLen - 16)) {
        fleeSign = 1;
      }
      c.stationFleeSign = fleeSign;
      const offPlatform =
        Math.abs(cLz) > zone.halfLen + 1.5 ||
        c.platformSide * cLx > zone.platCenterX + zone.platHalfW + 1.0;
      c.stationFleeOffRamp = offPlatform;
      if (offPlatform) {
        const dx = c.x - originX;
        const dz = c.z - originZ;
        const dist = Math.hypot(dx, dz);
        const outX = c.platformSide * zone.cosR;
        const outZ = -c.platformSide * zone.sinR;
        let fx = (dist > 0.2 ? dx / dist : zone.sinR * fleeSign) + outX * 0.55;
        let fz = (dist > 0.2 ? dz / dist : zone.cosR * fleeSign) + outZ * 0.55;
        const fLen = Math.hypot(fx, fz) || 1;
        c.fleeDirX = fx / fLen;
        c.fleeDirZ = fz / fLen;
      } else {
        c.fleeDirX = zone.sinR * fleeSign;
        c.fleeDirZ = zone.cosR * fleeSign;
      }
    } else {
      const dx = c.x - originX;
      const dz = c.z - originZ;
      const dist = Math.hypot(dx, dz);
      const angle = dist > 0.2 ? Math.atan2(dz, dx) : Math.random() * Math.PI * 2;
      c.fleeDirX = Math.cos(angle);
      c.fleeDirZ = Math.sin(angle);
    }
    c.state = 'flee';
    c.stateTimer = duration;
    c.partnerIdx = -1;
    c.patrolLoopIdx = -1;
    c.pauseTimer = 0;
    c.stuckTimer = 0;
    c.activeVenue = null;
    c.indoorBoost = 0;
  }

  private slideFleeDirection(
    curDirX: number,
    curDirZ: number,
    nx: number,
    nz: number,
    rx: number,
    rz: number,
    turnSign: number,
    blockedHard: boolean,
    out: { x: number; z: number }
  ) {
    const px = rx - nx;
    const pz = rz - nz;
    const pLen = Math.hypot(px, pz);
    if (!blockedHard && pLen > 1e-4) {
      // Slide cleanly along the collider wall/fence tangent with a gentle outward clearance bias!
      const wnx = px / pLen;
      const wnz = pz / pLen;
      const tx = -wnz;
      const tz = wnx;
      const tDot = curDirX * tx + curDirZ * tz;
      const tSign = Math.abs(tDot) < 0.18 ? turnSign : tDot >= 0 ? 1 : -1;
      const sx = tx * tSign * 0.9 + wnx * 0.42;
      const sz = tz * tSign * 0.9 + wnz * 0.42;
      const sLen = Math.hypot(sx, sz) || 1;
      out.x = sx / sLen;
      out.z = sz / sLen;
      return;
    }
    // Hard boundary (rail corridor, deep water, steep drop, or tight corner): deflect decisively ~108 deg away!
    const sx = -curDirX * 0.32 - curDirZ * turnSign * 0.94;
    const sz = -curDirZ * 0.32 + curDirX * turnSign * 0.94;
    const sLen = Math.hypot(sx, sz) || 1;
    out.x = sx / sLen;
    out.z = sz / sLen;
  }

  private clampToStationPlatform(
    zone: StationPlatformZone,
    side: -1 | 1,
    wx: number,
    wz: number,
    out: { x: number; z: number }
  ) {
    const dx = wx - zone.cx;
    const dz = wz - zone.cz;
    let lx = dx * zone.cosR - dz * zone.sinR;
    let lz = dx * zone.sinR + dz * zone.cosR;
    const minSide = zone.platCenterX - zone.platHalfW + 0.68;
    const maxSide = zone.platCenterX + zone.platHalfW - 0.68;
    const absLx = Math.max(minSide, Math.min(maxSide, side * lx));
    lx = side * absLx;
    const maxLz = zone.halfLen - 2.0;
    if (lz < -maxLz) lz = -maxLz;
    else if (lz > maxLz) lz = maxLz;
    out.x = zone.cx + lx * zone.cosR + lz * zone.sinR;
    out.z = zone.cz - lx * zone.sinR + lz * zone.cosR;
  }

  private pickStreetPointInto(townIdx: number, out: { x: number; z: number }) {
    const dist = this.districts[townIdx];
    const box = dist.streets[Math.floor(Math.random() * dist.streets.length)];
    out.x = box[0] + Math.random() * (box[1] - box[0]);
    out.z = box[2] + Math.random() * (box[3] - box[2]);
  }

  private pickVenueMatching(town: TownDistrict, kindA: VenueKind, kindB?: VenueKind, indoorOnly = false): TownVenue | null {
    const venues = town.venues;
    if (venues.length === 0) return null;
    const start = Math.floor(Math.random() * venues.length);
    for (let k = 0; k < venues.length; k++) {
      const v = venues[(start + k) % venues.length];
      if (indoorOnly && !v.indoor) continue;
      if (v.kind === kindA || (kindB !== undefined && v.kind === kindB)) return v;
    }
    if (indoorOnly) {
      for (let k = 0; k < venues.length; k++) {
        const v = venues[(start + k) % venues.length];
        if (v.indoor) return v;
      }
    }
    return venues[start];
  }

  private pickHubMatching(town: TownDistrict, kindA: HubKind, kindB?: HubKind): TownHub {
    const hubs = town.mingleHubs;
    const start = Math.floor(Math.random() * hubs.length);
    for (let k = 0; k < hubs.length; k++) {
      const h = hubs[(start + k) % hubs.length];
      if (h.kind === kindA || (kindB !== undefined && h.kind === kindB)) return h;
    }
    return hubs[start];
  }

  private hideCrowdSlot(slot: number) {
    this.dummy.position.set(0, -500, 0);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(0.0001, 0.0001, 0.0001);
    this.dummy.updateMatrix();
    for (let k = 0; k < this.crowdInsts.length; k++) {
      this.crowdInsts[k].setMatrixAt(slot, this.dummy.matrix);
    }
  }

  private assignShelterActivity(c: CrowdCitizen, town: TownDistrict, preferIndoor: boolean) {
    c.partnerIdx = -1;
    c.patrolLoopIdx = -1;
    c.pauseTimer = 0;
    // During storms or late night, ~55% duck inside a saloon/inn if available, ~45% shelter under covered porches
    if (preferIndoor && town.venues.length > 0 && Math.random() < 0.56) {
      const v = this.pickVenueMatching(town, 'saloon', 'inn', true);
      if (v && v.indoor) {
        c.state = 'visit_venue';
        c.activeVenue = v;
        c.venueStage = 0;
        c.tx = v.doorX;
        c.tz = v.doorZ;
        c.stateTimer = 18 + Math.random() * 18;
        return;
      }
    }
    c.activeVenue = null;
    if (town.shelters.length > 0) {
      // Pick closest shelter with mild variety so crowds distribute naturally under porches
      let bestIdx = Math.floor(Math.random() * town.shelters.length);
      let bestDist = Infinity;
      for (let s = 0; s < town.shelters.length; s++) {
        const sh = town.shelters[s];
        const d = Math.hypot(sh[0] - c.x, sh[1] - c.z) * (0.75 + Math.random() * 0.5);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = s;
        }
      }
      const chosen = town.shelters[bestIdx];
      c.state = 'shelter';
      c.mingleCenterX = chosen[0];
      c.mingleCenterZ = chosen[1];
      c.shelterHeading = chosen[3];
      c.tx = chosen[0] + (Math.random() - 0.5) * 1.8;
      c.tz = chosen[1] + (Math.random() - 0.5) * 1.8;
      c.stateTimer = 14 + Math.random() * 16;
      return;
    }
    this.pickStreetPointInto(c.townIndex, this.tmpPos);
    c.state = 'stroll';
    c.tx = this.tmpPos.x;
    c.tz = this.tmpPos.z;
    c.stateTimer = 12 + Math.random() * 10;
  }

  private chooseNextActivity(
    c: CrowdCitizen,
    idx: number,
    dayTimeHours: number,
    weather: WeatherType,
    skipConversationScan = false
  ) {
    const town = this.districts[c.townIndex];
    if (!town) return;
    c.partnerIdx = -1;
    c.activeVenue = null;
    c.patrolLoopIdx = -1;
    c.pauseTimer = 0;
    c.stuckTimer = 0;

    const isStorm = weather === 'rain' || weather === 'dust';
    const isNight = dayTimeHours >= 21.8 || dayTimeHours < 5.5;
    const isMorning = dayTimeHours >= 5.5 && dayTimeHours < 11.5;
    const isEvening = dayTimeHours >= 17.5 && dayTimeHours < 21.8;

    // Weather-aware shelter seeking during rain or desert dust storms (stoic citizens stay calm in light rain; nervous hurry indoors!)
    const stormShelterChance =
      c.personality === 'stoic' ? 0.35 : c.personality === 'nervous' ? 0.94 : 0.82;
    if (isStorm && Math.random() < stormShelterChance) {
      this.assignShelterActivity(c, town, true);
      return;
    }

    // Nighttime routine: retreat to sheltered porches, saloons/inns, or slow lantern-area patrols
    if (isNight) {
      const rn = Math.random();
      if (rn < 0.44) {
        this.assignShelterActivity(c, town, true);
        return;
      }
      if (rn < 0.72) {
        const hub = this.pickHubMatching(town, 'lantern', 'saloon_porch');
        const ang = Math.random() * Math.PI * 2;
        const rad = 1.0 + Math.random() * 2.0;
        c.state = 'mingle';
        c.mingleCenterX = hub.x;
        c.mingleCenterZ = hub.z;
        c.tx = hub.x + Math.cos(ang) * rad;
        c.tz = hub.z + Math.sin(ang) * rad;
        c.stateTimer = 14 + Math.random() * 16;
        return;
      }
      if (town.patrolLoops.length > 0) {
        const loopIdx = Math.floor(Math.random() * town.patrolLoops.length);
        const loop = town.patrolLoops[loopIdx];
        const wpIdx = Math.floor(Math.random() * loop.length);
        c.state = 'patrol';
        c.patrolLoopIdx = loopIdx;
        c.patrolWpIdx = wpIdx;
        c.patrolDir = Math.random() < 0.5 ? 1 : -1;
        c.tx = loop[wpIdx][0] + (Math.random() - 0.5) * 1.4;
        c.tz = loop[wpIdx][1] + (Math.random() - 0.5) * 1.4;
        c.stateTimer = 26 + Math.random() * 18;
        return;
      }
    }

    const r = Math.random();

    // Evening (and rowdy townsfolk during the day): lively saloon porches, cantinas & social gathering!
    if (isEvening || (c.personality === 'rowdy' && r < 0.42)) {
      if (r < 0.34 && town.venues.length > 0) {
        const v = this.pickVenueMatching(town, 'saloon', 'inn', false);
        if (v) {
          c.state = 'visit_venue';
          c.activeVenue = v;
          c.venueStage = 0;
          c.tx = v.doorX;
          c.tz = v.doorZ;
          c.stateTimer = 16 + Math.random() * 16;
          return;
        }
      }
      if (r < 0.64) {
        const hub = this.pickHubMatching(town, 'saloon_porch', 'lantern');
        const ang = Math.random() * Math.PI * 2;
        const rad = 1.1 + Math.random() * 2.3;
        c.state = 'mingle';
        c.mingleCenterX = hub.x;
        c.mingleCenterZ = hub.z;
        c.tx = hub.x + Math.cos(ang) * rad;
        c.tz = hub.z + Math.sin(ang) * rad;
        c.stateTimer = 12 + Math.random() * 16;
        return;
      }
    }

    // Morning: errands, lumberyard/bank/depot work patrols & visiting shops!
    if (isMorning) {
      if (r < 0.36 && town.patrolLoops.length > 0) {
        const loopIdx = Math.floor(Math.random() * town.patrolLoops.length);
        const loop = town.patrolLoops[loopIdx];
        // Start from nearest waypoint on loop for organic pathing
        let nearestWp = 0;
        let bestD = Infinity;
        for (let w = 0; w < loop.length; w++) {
          const d = Math.hypot(loop[w][0] - c.x, loop[w][1] - c.z);
          if (d < bestD) {
            bestD = d;
            nearestWp = w;
          }
        }
        c.state = 'patrol';
        c.patrolLoopIdx = loopIdx;
        c.patrolWpIdx = (nearestWp + 1) % loop.length;
        c.patrolDir = Math.random() < 0.5 ? 1 : -1;
        c.tx = loop[c.patrolWpIdx][0] + (Math.random() - 0.5) * 1.4;
        c.tz = loop[c.patrolWpIdx][1] + (Math.random() - 0.5) * 1.4;
        c.stateTimer = 28 + Math.random() * 20;
        return;
      }
      if (r < 0.56 && town.venues.length > 0) {
        const v = this.pickVenueMatching(town, 'shop', 'work', false);
        if (v) {
          c.state = 'visit_venue';
          c.activeVenue = v;
          c.venueStage = 0;
          c.tx = v.doorX;
          c.tz = v.doorZ;
          c.stateTimer = 14 + Math.random() * 12;
          return;
        }
      }
    }

    // General midday & balanced frontier life: multi-point patrol loops, pair conversations, hubs, venues, strolling!
    if (r < 0.28 && town.patrolLoops.length > 0) {
      const loopIdx = Math.floor(Math.random() * town.patrolLoops.length);
      const loop = town.patrolLoops[loopIdx];
      let nearestWp = 0;
      let bestD = Infinity;
      for (let w = 0; w < loop.length; w++) {
        const d = Math.hypot(loop[w][0] - c.x, loop[w][1] - c.z);
        if (d < bestD) {
          bestD = d;
          nearestWp = w;
        }
      }
      c.state = 'patrol';
      c.patrolLoopIdx = loopIdx;
      c.patrolWpIdx = (nearestWp + 1) % loop.length;
      c.patrolDir = Math.random() < 0.5 ? 1 : -1;
      c.tx = loop[c.patrolWpIdx][0] + (Math.random() - 0.5) * 1.4;
      c.tz = loop[c.patrolWpIdx][1] + (Math.random() - 0.5) * 1.4;
      c.stateTimer = 26 + Math.random() * 22;
    } else if (r < 0.50) {
      // Pair up with a nearby strolling/patrolling citizen in the same town to stop, face each other, nod & converse!
      let partner = -1;
      if (!skipConversationScan) {
        let bestPD = 9.0;
        for (let j = 0; j < this.crowd.length; j++) {
          if (j === idx) continue;
          const other = this.crowd[j];
          if (!other.alive || other.townIndex !== c.townIndex) continue;
          if ((other.state !== 'stroll' && other.state !== 'patrol') || other.partnerIdx !== -1) continue;
          const d = Math.hypot(other.x - c.x, other.z - c.z);
          if (d < bestPD && d > 1.2) {
            bestPD = d;
            partner = j;
          }
        }
      }
      if (partner !== -1) {
        const other = this.crowd[partner];
        c.state = 'converse';
        other.state = 'converse';
        c.patrolLoopIdx = -1;
        other.patrolLoopIdx = -1;
        c.partnerIdx = partner;
        other.partnerIdx = idx;
        const dur = 8 + Math.random() * 11;
        c.stateTimer = dur;
        other.stateTimer = dur;
        const mx = (c.x + other.x) * 0.5;
        const mz = (c.z + other.z) * 0.5;
        const ang = Math.atan2(other.z - c.z, other.x - c.x);
        c.tx = mx - Math.cos(ang) * 0.72;
        c.tz = mz - Math.sin(ang) * 0.72;
        other.tx = mx + Math.cos(ang) * 0.72;
        other.tz = mz + Math.sin(ang) * 0.72;
        return;
      }
      const hub = isMorning
        ? this.pickHubMatching(town, 'work', 'market')
        : this.pickHubMatching(town, 'plaza', 'market');
      const ang = Math.random() * Math.PI * 2;
      const rad = 1.1 + Math.random() * 2.4;
      c.state = 'mingle';
      c.mingleCenterX = hub.x;
      c.mingleCenterZ = hub.z;
      c.tx = hub.x + Math.cos(ang) * rad;
      c.tz = hub.z + Math.sin(ang) * rad;
      c.stateTimer = 10 + Math.random() * 14;
    } else if (r < 0.70) {
      const hub = isMorning
        ? this.pickHubMatching(town, 'work', 'market')
        : this.pickHubMatching(town, 'plaza', 'saloon_porch');
      const ang = Math.random() * Math.PI * 2;
      const rad = 1.1 + Math.random() * 2.4;
      c.state = 'mingle';
      c.mingleCenterX = hub.x;
      c.mingleCenterZ = hub.z;
      c.tx = hub.x + Math.cos(ang) * rad;
      c.tz = hub.z + Math.sin(ang) * rad;
      c.stateTimer = 10 + Math.random() * 14;
    } else if (r < 0.86 && town.venues.length > 0) {
      const venue = town.venues[Math.floor(Math.random() * town.venues.length)];
      c.state = 'visit_venue';
      c.activeVenue = venue;
      c.venueStage = 0;
      c.tx = venue.doorX;
      c.tz = venue.doorZ;
      c.stateTimer = 12 + Math.random() * 14;
    } else {
      this.pickStreetPointInto(c.townIndex, this.tmpPos);
      c.state = 'stroll';
      c.tx = this.tmpPos.x;
      c.tz = this.tmpPos.z;
      c.stateTimer = 14 + Math.random() * 12;
    }
  }

  private chooseStationActivity(c: CrowdCitizen, dayTimeHours: number, weather: WeatherType) {
    const zone = this.stationZones[c.stationZoneIdx];
    if (!zone) return;
    if (c.benchIdx >= 0) {
      this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
      c.benchSeat = null;
      c.benchIdx = -1;
    }
    const isStorm = weather === 'rain' || weather === 'dust';
    const isNight = dayTimeHours >= 21.8 || dayTimeHours < 5.5;
    const isMiddayClear = !isStorm && !isNight && dayTimeHours >= 11.0 && dayTimeHours < 17.5;

    // Higher bench sitting during clear midday & storms (under the grand train shed canopy!)
    const benchChance = isStorm ? 0.68 : isMiddayClear ? 0.62 : isNight ? 0.52 : 0.44;
    if (Math.random() < benchChance && zone.benches.length > 0) {
      const startOffset = Math.floor(Math.random() * zone.benches.length);
      for (let k = 0; k < zone.benches.length; k++) {
        const bi = (startOffset + k) % zone.benches.length;
        const b = zone.benches[bi];
        if (b.side !== c.platformSide) continue;
        const bKey = `${c.stationZoneIdx}_${bi}`;
        if (!this.benchOccupied.get(bKey)) {
          this.benchOccupied.set(bKey, true);
          c.benchSeat = b;
          c.benchIdx = bi;
          c.state = 'station_sit';
          c.tx = b.x;
          c.tz = b.z;
          c.stateTimer = 14 + Math.random() * 18;
          return;
        }
      }
    }
    // During rain/dust/night, stay beneath the sheltered central train shed canopy (|lz| <= 30); in clear daylight stroll full platform!
    const zSpan = isStorm || isNight ? 28 : 48;
    const lz = -zSpan + Math.random() * (zSpan * 2);
    const lxOffset = isStorm ? 0.45 : -0.7 + (Math.random() - 0.5) * 2.1;
    const lx = c.platformSide * (zone.platCenterX + lxOffset);
    c.tx = zone.cx + lx * zone.cosR + lz * zone.sinR;
    c.tz = zone.cz - lx * zone.sinR + lz * zone.cosR;
    this.clampToStationPlatform(zone, c.platformSide, c.tx, c.tz, this.tmpPos);
    c.tx = this.tmpPos.x;
    c.tz = this.tmpPos.z;
    c.state = isStorm ? 'station_wait' : Math.random() < 0.58 ? 'station_stroll' : 'station_wait';
    c.stateTimer = 8 + Math.random() * 14;
  }

  private buildTownCrowds() {
    const [cwDx, cwDz] = REGION_SHIFT.copper_wells;
    const [ssDx, ssDz] = REGION_SHIFT.silver_spur;
    const [iwDx, iwDz] = REGION_SHIFT.ironwood_depot;

    const shiftPts = (dx: number, dz: number, pts: [number, number][]): [number, number][] =>
      pts.map(([px, pz]) => [px + dx, pz + dz]);

    this.districts = [
      {
        name: 'Drybone Gulch',
        count: 46,
        streets: [
          [107, 123, -112, 52], // Main Street (North-to-South Grand Boulevard)
          [55, 67, -102, 54], // West Market Avenue
          [66, 90, -56, -2], // Central Town Square around Gazebo
          [140, 151, -80, 40], // East Rail Avenue
          [55, 150, -32, -22], // Central Cross Street
          [55, 148, 14, 22], // South Cross Street
        ],
        mingleHubs: [
          { x: 114, z: -31, label: 'Red Mesa Saloon Porch', kind: 'saloon_porch' },
          { x: 115, z: -50, label: 'Drybone Main Street', kind: 'lantern' },
          { x: 74, z: -20, label: 'Town Square Gazebo', kind: 'plaza' },
          { x: 62, z: -32, label: 'Iron Spur Saloon Square', kind: 'saloon_porch' },
          { x: 114, z: 16, label: 'South Market Corner', kind: 'market' },
          { x: 146, z: -34, label: 'Rail Station Approach', kind: 'work' },
          { x: 110, z: -68, label: 'Drybone Bank Corner', kind: 'work' },
        ],
        shelters: [
          [107.6, -31, 'Red Mesa Saloon Porch', -Math.PI / 2],
          [55.2, -32, 'Iron Spur Saloon Porch', -Math.PI / 2],
          [122.4, -36, 'Dusty Trails Inn Porch', Math.PI / 2],
          [55.2, -12, 'Western Star Inn Porch', -Math.PI / 2],
          [107.0, -12, 'Gilded Razor Awning', -Math.PI / 2],
          [74, -24.5, 'Town Square Gazebo Edge', Math.PI],
        ],
        patrolLoops: [
          // Main Street Boardwalk & Saloon Fronts Loop
          [
            [109, -68],
            [109, -46],
            [109, -28],
            [109, -10],
            [114, 15],
            [121, -8],
            [121, -34],
            [121, -60],
          ],
          // Town Square Gazebo & West Market Loop
          [
            [62, -62],
            [62, -32],
            [62, -10],
            [62, 16],
            [84, 16],
            [84, -14],
            [83, -46],
            [66, -54],
          ],
          // East Rail Avenue & Cross Streets Loop (well west of x=248 tracks!)
          [
            [114, -28],
            [144, -30],
            [146, -64],
            [146, 16],
            [114, 18],
          ],
        ],
        venues: [
          { name: 'Red Mesa Saloon', kind: 'saloon', doorX: 107.2, doorZ: -31, insideX: 99.5, insideZ: -32, indoor: true },
          { name: 'Iron Spur Saloon', kind: 'saloon', doorX: 54.8, doorZ: -32, insideX: 47.0, insideZ: -32, indoor: true },
          { name: 'Dusty Trails Inn', kind: 'inn', doorX: 122.8, doorZ: -36, insideX: 130.5, insideZ: -36, indoor: true },
          { name: 'Western Star Inn', kind: 'inn', doorX: 54.8, doorZ: -12, insideX: 47.0, insideZ: -12, indoor: true },
          { name: 'Gilded Razor Hair Saloon', kind: 'shop', doorX: 106.5, doorZ: -12, insideX: 99.2, insideZ: -12, indoor: true },
          { name: 'Drybone Bank Steps', kind: 'work', doorX: 108, doorZ: -70, insideX: 108, insideZ: -70, indoor: false },
        ],
        palette: ['#4b392c', '#6e523a', '#30343f', '#73382e', '#595246', '#7c6248', '#46544a', '#854c38'],
      },
      {
        name: 'Copper Wells',
        count: 46,
        streets: [
          [-247, -231, -178, -50], // Mine Row Main Street
          [-236, -228, -184, -172], // Copper Wells Sawmill / Lumberyard Work Apron
          [-181, -162, -168, -48], // East Timber & Smelter Boulevard
          [-281, -266, -164, -58], // West Foothill Lane
          [-280, -162, -108, -100], // Mid-Town Cross Road
          [-280, -162, -66, -58], // South Miners' Avenue
        ].map(([x0, x1, z0, z1]) => [
          x0 + cwDx,
          x1 + cwDx,
          z0 + cwDz,
          z1 + cwDz,
        ] as [number, number, number, number]),
        mingleHubs: (
          [
            [-239, -152, 'Copperhead Tavern Front', 'saloon_porch'],
            [-234, -179, 'Copper Wells Sawmill Yard', 'work'],
            [-239, -124, 'Pine Ridge Crossing', 'lantern'],
            [-172, -136, 'Timberline Saloon Plaza', 'saloon_porch'],
            [-172, -82, 'Smelter Square', 'work'],
            [-239, -76, 'South Mine Row', 'market'],
          ] as [number, number, string, HubKind][]
        ).map(([x, z, label, kind]) => ({ x: x + cwDx, z: z + cwDz, label, kind })),
        shelters: (
          [
            [-246.8, -154, 'Copperhead Tavern Porch', -Math.PI / 2],
            [-162.0, -138, 'Timberline Saloon Porch', Math.PI / 2],
            [-246.8, -135, 'Pine Ridge Inn Porch', -Math.PI / 2],
            [-162.0, -116, 'Mountain View Inn Porch', Math.PI / 2],
            [-230.8, -135, 'Copper Wells Barber Porch', Math.PI / 2],
          ] as [number, number, string, number][]
        ).map(([x, z, lbl, h]) => [x + cwDx, z + cwDz, lbl, h] as [number, number, string, number]),
        patrolLoops: [
          // Mine Row & Sawmill Lumberyard Work Loop
          shiftPts(cwDx, cwDz, [
            [-239, -174],
            [-233, -181],
            [-233, -154],
            [-233, -128],
            [-239, -104],
            [-239, -70],
            [-244, -106],
            [-244, -150],
          ]),
          // East Timber & Smelter Boulevard Loop
          shiftPts(cwDx, cwDz, [
            [-172, -160],
            [-166, -138],
            [-166, -116],
            [-172, -82],
            [-172, -62],
            [-177, -104],
          ]),
          // Foothill & Cross-Town Timber Loop
          shiftPts(cwDx, cwDz, [
            [-272, -154],
            [-272, -104],
            [-272, -64],
            [-239, -62],
            [-174, -62],
            [-174, -104],
            [-239, -104],
          ]),
        ],
        venues: [
          { name: 'Copperhead Tavern', kind: 'saloon' as VenueKind, doorX: -247.5, doorZ: -154, insideX: -255.0, insideZ: -154, indoor: true },
          { name: 'Timberline Saloon', kind: 'saloon' as VenueKind, doorX: -161.2, doorZ: -138, insideX: -153.2, insideZ: -138, indoor: true },
          { name: 'Pine Ridge Inn', kind: 'inn' as VenueKind, doorX: -247.5, doorZ: -135, insideX: -255.0, insideZ: -135, indoor: true },
          { name: 'Mountain View Inn', kind: 'inn' as VenueKind, doorX: -161.2, doorZ: -116, insideX: -153.2, insideZ: -116, indoor: true },
          { name: 'Copper Wells Hair Saloon', kind: 'shop' as VenueKind, doorX: -230.2, doorZ: -135, insideX: -222.8, insideZ: -135, indoor: true },
          { name: 'Copper Wells Sawmill', kind: 'work' as VenueKind, doorX: -234.0, doorZ: -180, insideX: -234.0, insideZ: -180, indoor: false },
        ].map((v) => ({
          ...v,
          doorX: v.doorX + cwDx,
          doorZ: v.doorZ + cwDz,
          insideX: v.insideX + cwDx,
          insideZ: v.insideZ + cwDz,
        })),
        palette: ['#404d3c', '#5e4633', '#363b42', '#6b4f3a', '#4a3a2d', '#546151', '#755b42'],
      },
      {
        name: 'Silver Spur',
        count: 46,
        streets: [
          [235, 256, 126, 244], // Mission Plaza & North Hacienda Blvd
          [170, 189, 126, 240], // West Mercado Avenue
          [275, 290, 136, 224], // East Pueblo Promenade
          [170, 288, 164, 174], // Grand Cross Paseo
          [170, 256, 210, 224], // Central Fountain Paseo
        ].map(([x0, x1, z0, z1]) => [
          x0 + ssDx,
          x1 + ssDx,
          z0 + ssDz,
          z1 + ssDz,
        ] as [number, number, number, number]),
        mingleHubs: (
          [
            [246, 210, 'Mission Plaza Well', 'plaza'],
            [256, 214, 'El Sol Cantina Terrace', 'saloon_porch'],
            [180, 186, 'Grand Mercado Plaza', 'market'],
            [172, 198, 'La Paloma Cantina Front', 'saloon_porch'],
            [246, 144, 'Hacienda Boulevard', 'lantern'],
          ] as [number, number, string, HubKind][]
        ).map(([x, z, label, kind]) => ({ x: x + ssDx, z: z + ssDz, label, kind })),
        shelters: (
          [
            [256.5, 214, 'El Sol Cantina Porch', Math.PI / 2],
            [169.8, 196, 'La Paloma Cantina Porch', -Math.PI / 2],
            [235.5, 214, 'Silver Spur Inn Porch', -Math.PI / 2],
            [169.8, 218, 'Posada del Sol Porch', -Math.PI / 2],
            [234.8, 233, 'Barbería del Sol Porch', -Math.PI / 2],
          ] as [number, number, string, number][]
        ).map(([x, z, lbl, h]) => [x + ssDx, z + ssDz, lbl, h] as [number, number, string, number]),
        patrolLoops: [
          // Mission Plaza & Cantina Promenade Loop
          shiftPts(ssDx, ssDz, [
            [246, 140],
            [252, 170],
            [254, 212],
            [246, 234],
            [238, 214],
            [238, 170],
          ]),
          // Grand Mercado & West Cantina Paseo
          shiftPts(ssDx, ssDz, [
            [174, 140],
            [174, 170],
            [172, 196],
            [172, 220],
            [186, 218],
            [186, 170],
          ]),
          // Grand Cross Paseo & East Promenade
          shiftPts(ssDx, ssDz, [
            [182, 169],
            [246, 169],
            [282, 169],
            [282, 214],
            [252, 216],
            [182, 216],
          ]),
        ],
        venues: [
          { name: 'El Sol Cantina', kind: 'saloon' as VenueKind, doorX: 257.2, doorZ: 214, insideX: 265.2, insideZ: 214, indoor: true },
          { name: 'La Paloma Cantina', kind: 'saloon' as VenueKind, doorX: 169.0, doorZ: 196, insideX: 161.0, insideZ: 196, indoor: true },
          { name: 'Silver Spur Inn', kind: 'inn' as VenueKind, doorX: 234.8, doorZ: 214, insideX: 227.0, insideZ: 214, indoor: true },
          { name: 'Posada del Sol Inn', kind: 'inn' as VenueKind, doorX: 169.0, doorZ: 218, insideX: 161.0, insideZ: 218, indoor: true },
          { name: 'Barbería del Sol', kind: 'shop' as VenueKind, doorX: 234.2, doorZ: 233, insideX: 226.8, insideZ: 233, indoor: true },
        ].map((v) => ({
          ...v,
          doorX: v.doorX + ssDx,
          doorZ: v.doorZ + ssDz,
          insideX: v.insideX + ssDx,
          insideZ: v.insideZ + ssDz,
        })),
        palette: ['#9c442d', '#c49654', '#386269', '#7d4d34', '#b89f7d', '#6e3226', '#4a6b5e'],
      },
      {
        name: 'Ironwood Town',
        count: 28,
        streets: [
          [1425, 1618, -1549, -1534], // Ironwood Town Main Street (E-W railhead boulevard on flat 36m plateau)
          [1513, 1527, -1536, -1466], // Station Connector Avenue (north-south link to Ironwood Rail Depot, well north of z=-1420 tracks)
          [1492, 1550, -1478, -1464], // Ironwood Rail Depot North Yard Plaza (strictly north of station tracks!)
          [396 + iwDx, 424 + iwDx, -422 + iwDz, -402 + iwDz], // Depot Front Yard & Telegraph Approach
          [424 + iwDx, 444 + iwDx, -424 + iwDz, -408 + iwDz], // East Freight Siding Apron
        ],
        mingleHubs: [
          { x: 1455, z: -1542, label: 'Ironwood Hotel & Saloon Front', kind: 'saloon_porch' as HubKind },
          { x: 1495, z: -1541, label: 'General Provisions Boardwalk', kind: 'market' as HubKind },
          { x: 1520, z: -1540, label: 'Ironwood Crossroads', kind: 'plaza' as HubKind },
          { x: 1560, z: -1541, label: 'Timber & Freight Office', kind: 'work' as HubKind },
          { x: 1520, z: -1472, label: 'Ironwood Rail Depot Approach', kind: 'lantern' as HubKind },
          { x: 423 + iwDx, z: -422 + iwDz, label: 'Ironwood Depot Porch', kind: 'lantern' as HubKind },
          { x: 408 + iwDx, z: -413 + iwDz, label: 'Telegraph & Freight Yard', kind: 'work' as HubKind },
          { x: 434 + iwDx, z: -416 + iwDz, label: 'East Depot Siding', kind: 'work' as HubKind },
        ],
        shelters: [
          [1455, -1548.5, 'Ironwood Hotel Awning', 0],
          [1496, -1548.5, 'Provisions Store Porch', 0],
          [1558, -1534.5, 'Freight Office Awning', Math.PI],
          [1475, -1534.5, 'Forge Timber Eave', Math.PI],
          [424 + iwDx, -423 + iwDz, 'Depot Station Awning', Math.PI - 0.35],
          [431 + iwDx, -424 + iwDz, 'Depot Freight Eave', Math.PI - 0.35],
        ],
        patrolLoops: [
          // Main Street Boardwalk Loop (Ironwood Town E-W)
          [
            [1432, -1547],
            [1472, -1547],
            [1520, -1547],
            [1568, -1547],
            [1610, -1544],
            [1610, -1535],
            [1568, -1535],
            [1520, -1535],
            [1472, -1535],
            [1432, -1535],
          ],
          // Town-to-Depot Connector & North Plaza Commuter Loop (strictly north of z=-1420 tracks!)
          [
            [1496, -1540],
            [1516, -1536],
            [1516, -1502],
            [1514, -1470],
            [1536, -1468],
            [1524, -1476],
            [1524, -1506],
            [1524, -1536],
            [1548, -1540],
          ],
          // East Depot Telegraph & Freight Siding Loop
          shiftPts(iwDx, iwDz, [
            [416, -421],
            [428, -421],
            [438, -414],
            [422, -406],
            [402, -412],
          ]),
        ],
        venues: [
          {
            name: 'Ironwood Hotel & Saloon',
            kind: 'saloon' as VenueKind,
            doorX: 1455,
            doorZ: -1548,
            insideX: 1455,
            insideZ: -1548,
            indoor: false,
          },
          {
            name: 'General Provisions Store',
            kind: 'shop' as VenueKind,
            doorX: 1496,
            doorZ: -1548,
            insideX: 1496,
            insideZ: -1548,
            indoor: false,
          },
          {
            name: 'Timber & Freight Office',
            kind: 'work' as VenueKind,
            doorX: 1558,
            doorZ: -1535,
            insideX: 1558,
            insideZ: -1535,
            indoor: false,
          },
          {
            name: 'Ironwood Forge',
            kind: 'work' as VenueKind,
            doorX: 1475,
            doorZ: -1535,
            insideX: 1475,
            insideZ: -1535,
            indoor: false,
          },
          {
            name: 'Ironwood Depot Office',
            kind: 'work' as VenueKind,
            doorX: 423 + iwDx,
            doorZ: -423 + iwDz,
            insideX: 423 + iwDx,
            insideZ: -423 + iwDz,
            indoor: false,
          },
        ],
        palette: ['#2e3644', '#5b4434', '#40484f', '#6b4d37', '#3c3a37', '#4e5b48', '#734532', '#64594c'],
      },
    ];

    this.districtCullSpheres.length = 0;
    for (let d = 0; d < this.districts.length; d++) {
      const streets = this.districts[d].streets;
      for (let s = 0; s < streets.length; s++) {
        const [minX, maxX, minZ, maxZ] = streets[s];
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const cy = groundHeightAt(cx, cz) + 2.0;
        const rad = Math.hypot(maxX - minX, maxZ - minZ) * 0.5 + 16;
        this.districtCullSpheres.push({ cx, cy, cz, rad });
      }
    }

    const colors: THREE.Color[] = [];
    let seed = 18997;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let ti = 0; ti < this.districts.length; ti++) {
      const town = this.districts[ti];
      for (let i = 0; i < town.count; i++) {
        // Distribute initial behaviors organically: multi-point patrol loops, mingling hubs, bar visitors & street strollers!
        const roll = rnd();
        let x: number;
        let z: number;
        let tx: number;
        let tz: number;
        let state: CrowdAiState = 'stroll';
        let mingleCenterX = 0;
        let mingleCenterZ = 0;
        let activeVenue: TownVenue | null = null;
        let venueStage = 0;
        let indoorBoost = 0;
        let patrolLoopIdx = -1;
        let patrolWpIdx = 0;
        const patrolDir: 1 | -1 = rnd() < 0.5 ? 1 : -1;

        if (roll < 0.24) {
          const hub = town.mingleHubs[i % town.mingleHubs.length];
          const ang = rnd() * Math.PI * 2;
          const rad = 1.2 + rnd() * 2.2;
          x = hub.x + Math.cos(ang) * rad;
          z = hub.z + Math.sin(ang) * rad;
          tx = x;
          tz = z;
          state = 'mingle';
          mingleCenterX = hub.x;
          mingleCenterZ = hub.z;
        } else if (roll < 0.40 && town.venues.length > 0) {
          const v = town.venues[i % town.venues.length];
          activeVenue = v;
          if (rnd() < 0.5 && v.indoor) {
            x = v.insideX + (rnd() - 0.5) * 3.2;
            z = v.insideZ + (rnd() - 0.5) * 3.2;
            tx = x;
            tz = z;
            venueStage = 2;
            indoorBoost = 0.2;
          } else {
            const box = town.streets[Math.floor(rnd() * town.streets.length)];
            x = box[0] + rnd() * (box[1] - box[0]);
            z = box[2] + rnd() * (box[3] - box[2]);
            tx = v.doorX;
            tz = v.doorZ;
            venueStage = 0;
          }
          state = 'visit_venue';
        } else if (roll < 0.72 && town.patrolLoops.length > 0) {
          patrolLoopIdx = i % town.patrolLoops.length;
          const loop = town.patrolLoops[patrolLoopIdx];
          patrolWpIdx = Math.floor(rnd() * loop.length);
          const nextWp = (patrolWpIdx + (patrolDir === 1 ? 1 : loop.length - 1)) % loop.length;
          x = loop[patrolWpIdx][0] + (rnd() - 0.5) * 1.4;
          z = loop[patrolWpIdx][1] + (rnd() - 0.5) * 1.4;
          patrolWpIdx = nextWp;
          tx = loop[nextWp][0] + (rnd() - 0.5) * 1.4;
          tz = loop[nextWp][1] + (rnd() - 0.5) * 1.4;
          state = 'patrol';
        } else {
          const box = town.streets[Math.floor(rnd() * town.streets.length)];
          const tBox = town.streets[Math.floor(rnd() * town.streets.length)];
          x = box[0] + rnd() * (box[1] - box[0]);
          z = box[2] + rnd() * (box[3] - box[2]);
          tx = tBox[0] + rnd() * (tBox[1] - tBox[0]);
          tz = tBox[2] + rnd() * (tBox[3] - tBox[2]);
          state = 'stroll';
        }

        const personality = NPC_PERSONALITIES[(ti * 11 + i) % NPC_PERSONALITIES.length];
        const personalitySpeedMult =
          personality === 'nervous'
            ? 1.18
            : personality === 'cheerful'
            ? 1.08
            : personality === 'rowdy'
            ? 1.06
            : personality === 'stoic'
            ? 0.92
            : personality === 'gruff'
            ? 0.86
            : 1.0;
        const baseSpeed = (0.74 + rnd() * 0.46) * personalitySpeedMult;
        const hatStyle = ((ti * 5 + i) % 3) as 0 | 1 | 2;
        const pGreetings = PERSONALITY_GREETINGS[personality];
        const citizenLine =
          rnd() < 0.65
            ? pGreetings[Math.floor(rnd() * pGreetings.length)]
            : CROWD_LINES[Math.floor(rnd() * CROWD_LINES.length)];
        const spawnY = groundHeightAt(x, z) + indoorBoost;
        const spawnHeading =
          state === 'mingle'
            ? Math.atan2(-(mingleCenterX - x), -(mingleCenterZ - z))
            : rnd() * Math.PI * 2;
        this.crowd.push({
          id: `crowd_${town.name.toLowerCase().replace(/\s+/g, '_')}_${i}`,
          name: CROWD_FIRST_NAMES[Math.floor(rnd() * CROWD_FIRST_NAMES.length)],
          townIndex: ti,
          townName: town.name,
          x,
          y: spawnY,
          z,
          tx,
          tz,
          heading: spawnHeading,
          headYawOffset: 0,
          baseSpeed,
          speed: baseSpeed,
          state,
          stateTimer: 8 + rnd() * 18,
          pauseTimer: 0,
          stuckTimer: 0,
          walkPhase: rnd() * Math.PI * 2,
          gesturePhase: rnd() * Math.PI * 2,
          partnerIdx: -1,
          patrolLoopIdx,
          patrolWpIdx,
          patrolDir,
          mingleCenterX,
          mingleCenterZ,
          shelterHeading: 0,
          venueStage,
          activeVenue,
          indoorBoost,
          fleeDirX: 0,
          fleeDirZ: 1,
          hp: 55,
          alive: true,
          fallProgress: 0,
          fallYaw: rnd() * Math.PI * 2,
          twitchTimer: 0,
          coatColor: new THREE.Color(town.palette[i % town.palette.length]),
          line: citizenLine,
          stationZoneIdx: -1,
          destStationZoneIdx: -1,
          platformSide: 1,
          benchSeat: null,
          benchIdx: -1,
          boardTrainId: null,
          stationFleeOffRamp: false,
          stationFleeSign: 1,
          fleeShotX: 0,
          fleeShotZ: 0,
          interactTimer: 0,
          wasVirtual: false,
          personality,
          hatStyle,
          spawnX: x,
          spawnY,
          spawnZ: z,
          spawnHeading,
          spawnTx: tx,
          spawnTz: tz,
          spawnState: state,
          spawnIndoorBoost: indoorBoost,
          spawnVenueStage: venueStage,
          spawnActiveVenue: activeVenue,
          spawnStationZoneIdx: -1,
          spawnPlatformSide: 1,
          spawnBenchSeat: null,
          spawnBenchIdx: -1,
          maxHp: 55,
        });
        colors.push(new THREE.Color(town.palette[i % town.palette.length]));
      }
    }

    // Populate all 4 Grand Railway Stations with living passengers (seated on benches, waiting, strolling & boarding/disembarking trains!)
    const travelerPalette = [
      '#2c3442', '#5b3c2c', '#3d4a3a', '#6b2f2a', '#4a433c',
      '#78593c', '#2b282b', '#4d5c66', '#824c34', '#5c5448',
    ];
    for (let zi = 0; zi < this.stationZones.length; zi++) {
      const zone = this.stationZones[zi];
      const toWorld = (lx: number, lz: number): [number, number] => [
        zone.cx + lx * zone.cosR + lz * zone.sinR,
        zone.cz - lx * zone.sinR + lz * zone.cosR,
      ];
      const sideBenches = (s: -1 | 1) =>
        zone.benches
          .map((b, bi) => ({ b, bi }))
          .filter((entry) => entry.b.side === s);
      const leftBenches = sideBenches(-1);
      const rightBenches = sideBenches(1);

      const passengerCount = 14; // 7 per platform side -> balanced, realistic grand terminals without overcrowding!
      for (let pi = 0; pi < passengerCount; pi++) {
        const side: -1 | 1 = pi % 2 === 0 ? -1 : 1;
        const sideIndex = Math.floor(pi / 2); // 0..6 on each side
        const coatHex = travelerPalette[(zi * 7 + pi) % travelerPalette.length];
        const coatColor = new THREE.Color(coatHex);

        let x: number;
        let z: number;
        let tx: number;
        let tz: number;
        let heading: number;
        let state: CrowdAiState;
        let benchSeat: StationBenchSeat | null = null;
        let benchIdx = -1;

        const benches = side === -1 ? leftBenches : rightBenches;
        if (sideIndex < 3 && sideIndex < benches.length) {
          const pickIdx = (sideIndex * 2 + (pi % 3)) % benches.length;
          const picked = benches[pickIdx];
          const bKey = `${zi}_${picked.bi}`;
          if (!this.benchOccupied.get(bKey)) {
            this.benchOccupied.set(bKey, true);
            benchSeat = picked.b;
            benchIdx = picked.bi;
            x = picked.b.x;
            z = picked.b.z;
            tx = x;
            tz = z;
            heading = picked.b.heading;
            state = 'station_sit';
          } else {
            const lz = -46 + rnd() * 92;
            const lx = side * (zone.platCenterX - 0.6 + (rnd() - 0.5) * 2.2);
            [x, z] = toWorld(lx, lz);
            tx = x;
            tz = z;
            heading = Math.atan2(-(-side * zone.cosR), -(side * zone.sinR));
            state = 'station_wait';
          }
        } else if (sideIndex < 6) {
          const lz = -48 + rnd() * 96;
          const lx = side * (zone.platCenterX - 0.7 + (rnd() - 0.5) * 2.2);
          [x, z] = toWorld(lx, lz);
          const tlz = -48 + rnd() * 96;
          const tlx = side * (zone.platCenterX - 0.7 + (rnd() - 0.5) * 2.2);
          [tx, tz] = toWorld(tlx, tlz);
          heading = Math.atan2(-(-side * zone.cosR), -(side * zone.sinR));
          state = sideIndex % 2 === 0 ? 'station_stroll' : 'station_wait';
        } else {
          const lz = -16 + rnd() * 32;
          const lx = side * (zone.platCenterX - zone.platHalfW + 0.65);
          [x, z] = toWorld(lx, lz);
          tx = x;
          tz = z;
          heading = Math.atan2(-(-side * zone.cosR), -(side * zone.sinR));
          state = 'station_aboard';
        }

        const paxPersonality = NPC_PERSONALITIES[(zi * 7 + pi) % NPC_PERSONALITIES.length];
        const paxSpeedMult =
          paxPersonality === 'nervous'
            ? 1.15
            : paxPersonality === 'gruff'
            ? 0.88
            : paxPersonality === 'cheerful'
            ? 1.07
            : 1.0;
        const baseSpeed = (0.82 + rnd() * 0.38) * paxSpeedMult;
        const paxHatStyle = ((zi * 3 + pi) % 3) as 0 | 1 | 2;
        this.crowd.push({
          id: `station_${zi}_pax_${pi}`,
          name: CROWD_FIRST_NAMES[Math.floor(rnd() * CROWD_FIRST_NAMES.length)],
          townIndex: -1,
          townName: zone.stationName,
          x,
          y: zone.deckY,
          z,
          tx,
          tz,
          heading,
          headYawOffset: 0,
          baseSpeed,
          speed: baseSpeed,
          state,
          stateTimer: state === 'station_aboard' ? 0 : 7 + rnd() * 16,
          pauseTimer: 0,
          stuckTimer: 0,
          walkPhase: rnd() * Math.PI * 2,
          gesturePhase: rnd() * Math.PI * 2,
          partnerIdx: -1,
          patrolLoopIdx: -1,
          patrolWpIdx: 0,
          patrolDir: 1,
          mingleCenterX: zone.cx,
          mingleCenterZ: zone.cz,
          shelterHeading: 0,
          venueStage: 0,
          activeVenue: null,
          indoorBoost: 0,
          fleeDirX: 0,
          fleeDirZ: 1,
          hp: 55,
          alive: true,
          fallProgress: 0,
          fallYaw: rnd() * Math.PI * 2,
          twitchTimer: 0,
          coatColor,
          line: STATION_PASSENGER_LINES[Math.floor(rnd() * STATION_PASSENGER_LINES.length)],
          stationZoneIdx: zi,
          destStationZoneIdx: zi,
          platformSide: side,
          benchSeat,
          benchIdx,
          boardTrainId: null,
          stationFleeOffRamp: false,
          stationFleeSign: 1,
          fleeShotX: 0,
          fleeShotZ: 0,
          interactTimer: 0,
          wasVirtual: false,
          personality: paxPersonality,
          hatStyle: paxHatStyle,
          spawnX: x,
          spawnY: zone.deckY,
          spawnZ: z,
          spawnHeading: heading,
          spawnTx: tx,
          spawnTz: tz,
          spawnState: state,
          spawnIndoorBoost: 0,
          spawnVenueStage: 0,
          spawnActiveVenue: null,
          spawnStationZoneIdx: zi,
          spawnPlatformSide: side,
          spawnBenchSeat: benchSeat,
          spawnBenchIdx: benchIdx,
          maxHp: 55,
        });
        colors.push(coatColor);
      }
    }

    const total = this.crowd.length;
    // High-poly shared instanced citizen geometries with articulated pelvis, contoured thighs & knee-jointed Western boots!
    const torsoGeo = createSculptedTorso(0.215, 0.168, 0.185, 0.64, 24);
    torsoGeo.translate(0, -0.32, 0);
    const pelvisGeo = createSculptedPelvisGeo();
    const headGeo = createSculptedHumanHead(0.134, 24);
    // Smooth outward-facing lathed Western brim+crown hat (strictly bottom-to-top for CCW outward normals!)
    const hatGeo = createLatheProfile(
      [
        [0.004, -0.008],
        [0.155, -0.008],
        [0.23, -0.004],
        [0.33, 0.018],
        [0.325, 0.036],
        [0.24, 0.014],
        [0.164, 0.018],
        [0.152, 0.11],
        [0.128, 0.162],
        [0.004, 0.166],
      ],
      28
    );
    // Subtle authentic Western side-curl & front dip on the crowd hats
    const hPos = hatGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hPos.count; i++) {
      const hx = hPos.getX(i);
      const hy = hPos.getY(i);
      const hz = hPos.getZ(i);
      const rad = Math.hypot(hx, hz);
      if (rad > 0.165) {
        const t = THREE.MathUtils.clamp((rad - 0.165) / 0.165, 0, 1);
        const sideCurl = Math.pow(t, 1.5) * Math.pow(Math.abs(hx) / Math.max(0.01, rad), 2) * 0.048;
        const frontDip = -Math.pow(t, 1.5) * Math.pow(Math.abs(hz) / Math.max(0.01, rad), 2) * 0.024;
        hPos.setY(i, hy + sideCurl + frontDip);
      }
    }
    hatGeo.computeVertexNormals();

    const thighGeo = createSculptedThighGeo();
    const shinBootGeo = createSculptedShinBootGeo();
    const armGeo = new THREE.CapsuleGeometry(0.058, 0.44, 10, 16);

    const coatMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: this.torsoTexture ?? undefined,
      roughness: 0.86,
    });
    const armCoatMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86 });
    const skinMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: this.faceTextures.rugged ?? undefined,
      roughness: 0.72,
    });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 });
    const pantMat = new THREE.MeshStandardMaterial({
      color: '#3c3735',
      roughness: 0.88,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: '#231812',
      roughness: 0.68,
    });

    this.crowdTorsoInst = new THREE.InstancedMesh(torsoGeo, coatMat, total);
    this.crowdPelvisInst = new THREE.InstancedMesh(pelvisGeo, pantMat, total);
    this.crowdHeadInst = new THREE.InstancedMesh(headGeo, skinMat, total);
    this.crowdHatInst = new THREE.InstancedMesh(hatGeo, hatMat, total);
    this.crowdThighLInst = new THREE.InstancedMesh(thighGeo, pantMat, total);
    this.crowdThighRInst = new THREE.InstancedMesh(thighGeo, pantMat, total);
    this.crowdShinLInst = new THREE.InstancedMesh(shinBootGeo, bootMat, total);
    this.crowdShinRInst = new THREE.InstancedMesh(shinBootGeo, bootMat, total);
    this.crowdArmLInst = new THREE.InstancedMesh(armGeo, armCoatMat, total);
    this.crowdArmRInst = new THREE.InstancedMesh(armGeo, armCoatMat, total);

    this.crowdTorsoInst.castShadow = true;
    this.crowdPelvisInst.castShadow = false;
    this.crowdHeadInst.castShadow = false;
    this.crowdThighLInst.castShadow = false;
    this.crowdThighRInst.castShadow = false;
    this.crowdShinLInst.castShadow = false;
    this.crowdShinRInst.castShadow = false;
    this.crowdThighLInst.receiveShadow = true;
    this.crowdThighRInst.receiveShadow = true;
    this.crowdShinLInst.receiveShadow = true;
    this.crowdShinRInst.receiveShadow = true;

    // Prevent Three.js from frustum-culling instanced town & station crowds when world origin leaves camera view!
    this.crowdInsts = [
      this.crowdTorsoInst,
      this.crowdPelvisInst,
      this.crowdHeadInst,
      this.crowdHatInst,
      this.crowdThighLInst,
      this.crowdThighRInst,
      this.crowdShinLInst,
      this.crowdShinRInst,
      this.crowdArmLInst,
      this.crowdArmRInst,
    ];
    for (let k = 0; k < this.crowdInsts.length; k++) {
      this.crowdInsts[k].frustumCulled = false;
      this.crowdInsts[k].count = total;
    }

    const skinTints = [
      new THREE.Color('#fff5ec'),
      new THREE.Color('#f4dfcc'),
      new THREE.Color('#e8c8ad'),
      new THREE.Color('#dab496'),
      new THREE.Color('#fce8d6'),
    ];
    const hatPalette = [
      new THREE.Color('#281e17'),
      new THREE.Color('#4a3423'),
      new THREE.Color('#6b4c32'),
      new THREE.Color('#35302c'),
      new THREE.Color('#8a6f4e'),
      new THREE.Color('#232730'),
      new THREE.Color('#5c3b28'),
    ];
    for (let i = 0; i < total; i++) {
      this.crowdTorsoInst.setColorAt(i, colors[i]);
      this.crowdArmLInst.setColorAt(i, colors[i]);
      this.crowdArmRInst.setColorAt(i, colors[i]);
      this.crowdHeadInst.setColorAt(i, skinTints[i % skinTints.length]);
      this.crowdHatInst.setColorAt(i, hatPalette[(i * 3) % hatPalette.length]);
    }
    if (this.crowdTorsoInst.instanceColor) this.crowdTorsoInst.instanceColor.needsUpdate = true;
    if (this.crowdArmLInst.instanceColor) this.crowdArmLInst.instanceColor.needsUpdate = true;
    if (this.crowdArmRInst.instanceColor) this.crowdArmRInst.instanceColor.needsUpdate = true;
    if (this.crowdHeadInst.instanceColor) this.crowdHeadInst.instanceColor.needsUpdate = true;
    if (this.crowdHatInst.instanceColor) this.crowdHatInst.instanceColor.needsUpdate = true;

    this.scene.add(
      this.crowdTorsoInst,
      this.crowdPelvisInst,
      this.crowdHeadInst,
      this.crowdHatInst,
      this.crowdThighLInst,
      this.crowdThighRInst,
      this.crowdShinLInst,
      this.crowdShinRInst,
      this.crowdArmLInst,
      this.crowdArmRInst
    );
  }

  private createActor(def: NpcDefinition): NpcActor {
    const g = new THREE.Group();
    const y = def.fixedY !== undefined ? def.fixedY : groundHeightAt(def.x, def.z) + (def.indoorFloorBoost ?? 0);
    g.position.set(def.x, y, def.z);
    g.rotation.y = def.heading;

    const coatMat = new THREE.MeshStandardMaterial({ color: def.coatColor, roughness: 0.84 });
    const chestVestMat = new THREE.MeshStandardMaterial({
      color: def.coatColor,
      map: this.torsoTexture ?? undefined,
      roughness: 0.84,
    });
    const shirtMat = new THREE.MeshStandardMaterial({ color: def.shirtColor, roughness: 0.88 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#2b2522', roughness: 0.9 });
    const bootMat = new THREE.MeshStandardMaterial({ color: '#1b130e', roughness: 0.62 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#c69370', roughness: 0.7 });
    const faceVariant: FaceTextureVariant =
      def.role === 'innkeeper' || def.role === 'dealer' || def.name.includes('Ruby') || def.name.includes('Clara') || def.name.includes('Mabel') || def.name.includes('Tessa') || def.name.includes('Martha') || def.name.includes('Hannah') || def.name.includes('Sofia') || def.name.includes('Rosa')
        ? 'clean'
        : def.role === 'sheriff' || def.role === 'conductor' || def.shopKind === 'gunsmith'
        ? 'mustache'
        : def.role === 'barkeep' || def.shopKind === 'stable'
        ? 'weathered'
        : 'rugged';
    const faceMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: this.faceTextures[faceVariant] ?? undefined,
      roughness: 0.72,
    });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#2d2118', roughness: 0.88 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d8b058', roughness: 0.3, metalness: 0.85 });

    // Sculpted pelvis & articulated hip -> contoured thigh -> knee -> tapered calf + Western boot!
    const pelvis = new THREE.Mesh(createSculptedPelvisGeo(), pantsMat);
    pelvis.position.set(0, 0.91, 0);
    pelvis.castShadow = true;
    g.add(pelvis);

    const { shaftGeo, footGeo, heelGeo } = createSculptedWesternBoot(22);
    const thighGeo = createSculptedThighGeo();
    const calfGeo = createLatheProfile(
      [
        [0.004, -0.34],
        [0.06, -0.32],
        [0.072, -0.18],
        [0.076, -0.08],
        [0.068, 0.01],
        [0.004, 0.04],
      ],
      18
    );
    const makeLeg = (lx: number) => {
      const leg = new THREE.Group();
      leg.position.set(lx, 0.9, 0);
      const thigh = new THREE.Mesh(thighGeo, pantsMat);
      thigh.castShadow = true;
      leg.add(thigh);

      const shin = new THREE.Group();
      shin.position.set(0, -0.44, 0);
      const calf = new THREE.Mesh(calfGeo, pantsMat);
      calf.castShadow = true;
      const bootShaft = new THREE.Mesh(shaftGeo, bootMat);
      bootShaft.position.y = -0.43;
      bootShaft.castShadow = true;
      const bootFoot = new THREE.Mesh(footGeo, bootMat);
      bootFoot.position.set(0, -0.425, -0.02);
      const bootHeel = new THREE.Mesh(heelGeo, bootMat);
      bootHeel.position.set(0, -0.47, 0.025);
      shin.add(calf, bootShaft, bootFoot, bootHeel);
      leg.add(shin);

      g.add(leg);
      return { leg, shin };
    };
    const { leg: leftLeg, shin: leftShin } = makeLeg(-0.115);
    const { leg: rightLeg, shin: rightShin } = makeLeg(0.115);

    const torso = new THREE.Group();
    torso.position.y = 0.94;
    g.add(torso);

    const chest = new THREE.Mesh(createSculptedTorso(0.215, 0.168, 0.185, 0.62, 30), chestVestMat);
    chest.castShadow = true;
    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.104, 0.31, 14, 24), coatMat);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.y = 0.56;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.032, 12, 28), shirtMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.63;
    const belt = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.022, 12, 32),
      new THREE.MeshStandardMaterial({ color: '#2b1910', roughness: 0.65 })
    );
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.12, 0.8, 1.0);
    belt.position.y = 0.06;
    const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.048, 0.024), brassMat);
    beltBuckle.position.set(0, 0.06, -0.156);
    torso.add(chest, shoulders, collar, belt, beltBuckle);

    // Frontier neckerchief bandana for marshals, gunsmiths, stable masters & wranglers!
    if (def.role === 'sheriff' || def.shopKind === 'gunsmith' || def.shopKind === 'stable' || def.patrolPoints) {
      const bandanaColor = def.role === 'sheriff' ? '#24344c' : def.shopKind === 'gunsmith' ? '#7a261e' : '#963b28';
      const bandanaMat = new THREE.MeshStandardMaterial({ color: bandanaColor, roughness: 0.85 });
      const bandana = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.14, 4), bandanaMat);
      bandana.rotation.x = Math.PI;
      bandana.rotation.y = Math.PI * 0.25;
      bandana.scale.set(1.15, 1.0, 0.45);
      bandana.position.set(0, 0.55, -0.135);
      torso.add(bandana);
    }

    const armMat = def.role === 'barkeep' || def.role === 'barber' ? shirtMat : coatMat;
    const makeArm = (sx: number) => {
      const armPivot = new THREE.Group();
      armPivot.position.set(sx, 0.54, 0);
      const armMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.42, 12, 22), armMat);
      armMesh.position.y = -0.24;
      armMesh.castShadow = true;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), skinMat);
      hand.position.y = -0.49;
      armPivot.add(armMesh, hand);
      torso.add(armPivot);
      return armPivot;
    };
    const leftArm = makeArm(-0.25);
    const rightArm = makeArm(0.25);

    if (def.role === 'barkeep' || def.role === 'barber') {
      const apron = new THREE.Mesh(
        new THREE.CylinderGeometry(0.195, 0.215, 0.64, 24, 4, true, -Math.PI * 0.34, Math.PI * 0.68),
        new THREE.MeshStandardMaterial({ color: '#e6decb', roughness: 0.88, side: THREE.DoubleSide })
      );
      apron.rotation.y = Math.PI;
      apron.position.set(0, 0.08, -0.01);
      torso.add(apron);
    }

    const head = new THREE.Group();
    head.position.y = 0.81;
    torso.add(head);

    const skull = new THREE.Mesh(createSculptedHumanHead(0.136, 30), faceMat);
    skull.castShadow = true;
    head.add(skull);

    // Sculpted nose & ears complementing the expressive procedural frontier face texture!
    const nose = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.028, 8, 12), skinMat);
    nose.rotation.x = -0.35;
    nose.position.set(0, -0.008, -0.128);
    head.add(nose);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.007, 8, 14, Math.PI * 1.3), skinMat);
      ear.rotation.y = side * (Math.PI / 2);
      ear.position.set(side * 0.114, 0, 0.01);
      head.add(ear);
    }

    if (def.hatColor) {
      const hatMat = new THREE.MeshStandardMaterial({ color: def.hatColor, roughness: 0.85 });
      const hatGrp = new THREE.Group();
      hatGrp.position.y = 0.11;
      if (def.role === 'conductor') {
        // Classic 1880s Peaked Railroad Conductor Cap with gleaming brass emblem!
        const capCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.138, 0.105, 24), hatMat);
        capCrown.position.y = 0.04;
        capCrown.castShadow = true;
        const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.141, 0.141, 0.026, 24), brassMat);
        capBand.position.y = 0.004;
        const capVisor = new THREE.Mesh(
          new THREE.CylinderGeometry(0.145, 0.165, 0.014, 16, 1, false, Math.PI * 0.65, Math.PI * 0.7),
          new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.35 })
        );
        capVisor.position.set(0, -0.008, -0.045);
        const capBadge = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.028, 0.014), brassMat);
        capBadge.position.set(0, 0.042, -0.142);
        hatGrp.add(capCrown, capBand, capVisor, capBadge);
      } else if (def.role === 'dealer' || def.role === 'pianist') {
        // Sleek Flat-Brim Western Gambler Hat with crimson/gold ribbon
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.285, 0.016, 28), hatMat);
        brim.castShadow = true;
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.146, 0.115, 24), hatMat);
        crown.position.y = 0.062;
        crown.castShadow = true;
        const ribbon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.148, 0.148, 0.024, 24),
          new THREE.MeshStandardMaterial({ color: '#7a2520', roughness: 0.65 })
        );
        ribbon.position.y = 0.022;
        hatGrp.add(brim, crown, ribbon);
      } else {
        // Iconic Pinched Western Stetson Hat
        const bandMat = new THREE.MeshStandardMaterial({ color: '#6b3a24', roughness: 0.78 });
        const { brimGeo, crownGeo, bandGeo } = createPinchedStetsonHat(0.34, 0.16, 0.18, 36);
        const brim = new THREE.Mesh(brimGeo, hatMat);
        brim.castShadow = true;
        const crown = new THREE.Mesh(crownGeo, hatMat);
        crown.castShadow = true;
        const hatBand = new THREE.Mesh(bandGeo, bandMat);
        hatGrp.add(brim, crown, hatBand);
      }
      head.add(hatGrp);
    } else {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.144, 24, 18), hairMat);
      hair.scale.set(0.92, 0.88, 1.02);
      hair.position.set(0, 0.055, 0.018);
      head.add(hair);
    }

    if (def.role === 'sheriff') {
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.036, 1),
        new THREE.MeshStandardMaterial({ color: '#e3b862', roughness: 0.25, metalness: 0.9 })
      );
      star.scale.set(1, 1, 0.35);
      star.position.set(-0.08, 0.44, -0.158);
      torso.add(star);
    }

    // Pianists sit on the piano bench facing the ivory keyboard with naturally bent knees!
    if (def.role === 'pianist') {
      leftLeg.position.y = 0.54;
      rightLeg.position.y = 0.54;
      leftLeg.rotation.x = 1.46;
      rightLeg.rotation.x = 1.46;
      leftShin.rotation.x = -1.42;
      rightShin.rotation.x = -1.42;
      torso.position.y = 0.62;
    }

    this.scene.add(g);
    return {
      def,
      group: g,
      torso,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      leftShin,
      rightShin,
      position: new THREE.Vector3(def.x, y, def.z),
      heading: def.heading,
      homeX: def.x,
      homeZ: def.z,
      homeHeading: def.heading,
      spawnX: def.x,
      spawnY: y,
      spawnZ: def.z,
      spawnHeading: def.heading,
      maxHp: 75,
      headYaw: 0,
      headPitch: 0,
      idleActionTimer: 2.5 + Math.random() * 5.0,
      idleActionKind: 0,
      patrolIndex: 0,
      waitTimer: 2 + Math.random() * 4,
      walkPhase: Math.random() * 6,
      hp: 75,
      alive: true,
      fallProgress: 0,
      fallYaw: def.heading,
      twitchTimer: 0,
      fleeTimer: 0,
      fleeDirX: 0,
      fleeDirZ: 1,
      alertTimer: 0,
      alertTargetX: def.x,
      alertTargetZ: def.z,
      interactTimer: 0,
      personality:
        def.personality ??
        (def.role === 'sheriff'
          ? 'stoic'
          : def.role === 'barkeep' || def.role === 'pianist'
          ? 'cheerful'
          : def.role === 'dealer'
          ? 'rowdy'
          : def.role === 'conductor' || def.role === 'innkeeper'
          ? 'friendly'
          : def.shopKind === 'gunsmith'
          ? 'gruff'
          : 'friendly'),
    };
  }

  /**
   * Triggers town-wide panic when gunfire erupts or a citizen is slain!
   * Living townsfolk break conversations, flee saloons/plazas, and sprint away!
   */
  alertGunfire(originX: number, originZ: number, lethal: boolean): number {
    const panicRadius = lethal ? 98 : 74;
    let panickedCount = 0;

    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      if (!c.alive || c.state === 'station_aboard') continue;
      const dx = c.x - originX;
      const dz = c.z - originZ;
      const dist = Math.hypot(dx, dz);
      const effPanicRadius =
        c.personality === 'nervous'
          ? panicRadius * 1.35
          : c.personality === 'stoic'
          ? panicRadius * 0.78
          : panicRadius;
      if (dist < effPanicRadius) {
        const fleeDur =
          ((lethal ? 16 : 11) + Math.random() * 6) *
          (c.personality === 'nervous' ? 1.3 : c.personality === 'stoic' ? 0.78 : 1.0);
        if (c.stationZoneIdx >= 0) {
          this.triggerStationFlee(c, originX, originZ, fleeDur);
        } else {
          const angle = dist > 0.2 ? Math.atan2(dz, dx) : Math.random() * Math.PI * 2;
          const jitter = (Math.random() - 0.5) * 0.72;
          c.fleeDirX = Math.cos(angle + jitter);
          c.fleeDirZ = Math.sin(angle + jitter);
          c.state = 'flee';
          c.stateTimer = fleeDur;
          c.partnerIdx = -1;
          c.patrolLoopIdx = -1;
          c.pauseTimer = 0;
          c.stuckTimer = 0;
          c.activeVenue = null;
          c.indoorBoost = 0;
        }
        panickedCount++;
      }
    }

    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive) continue;
      if (a.def.shopKind || a.def.role === 'conductor') continue; // Shopkeepers & station conductors remain safely at their posts!
      const dx = a.position.x - originX;
      const dz = a.position.z - originZ;
      const dist = Math.hypot(dx, dz);
      if (dist < panicRadius * 0.78) {
        if (this.activeNpcId === a.def.id) this.closeDialogue();
        if (a.def.role === 'sheriff' && !lethal) {
          // Lawmen stay vigilant and face the gunfire rather than fleeing blindly!
          a.alertTimer = 10 + Math.random() * 4;
          a.alertTargetX = originX;
          a.alertTargetZ = originZ;
        } else {
          const angle = dist > 0.2 ? Math.atan2(dz, dx) : Math.random() * Math.PI * 2;
          a.fleeDirX = Math.cos(angle);
          a.fleeDirZ = Math.sin(angle);
          a.fleeTimer = (lethal ? 15 : 10) + Math.random() * 5;
        }
        panickedCount++;
      }
    }

    return panickedCount;
  }

  /**
   * Raycast a player gunshot against ALL Hero NPCs & 270 Crowd Citizens — BOTH living AND dead corpses!
   * Living NPCs take damage & collapse when killed; shooting dead corpses twitches them for visceral blood bursts!
   */
  raycastAndShootNpc(
    ray: THREE.Ray,
    maxRange: number,
    damageBody: number,
    damageHead: number
  ): NpcShotResult | null {
    let bestDist = maxRange;
    type BestHit = {
      kind: 'hero' | 'crowd';
      index: number;
      point: THREE.Vector3;
      isHeadshot: boolean;
      wasAlreadyDead: boolean;
    };
    let bestHit = null as BestHit | null;

    const tmpPt = new THREE.Vector3();
    const closest = new THREE.Vector3();

    const testEntity = (
      kind: 'hero' | 'crowd',
      index: number,
      ex: number,
      ey: number,
      ez: number,
      alive: boolean,
      fallYaw: number
    ) => {
      // Quick coarse distance reject
      const originDist = Math.hypot(ex - ray.origin.x, ez - ray.origin.z);
      if (originDist > maxRange + 2) return;

      if (alive) {
        // 1. Head sphere check
        tmpPt.set(ex, ey + 1.72, ez);
        ray.closestPointToPoint(tmpPt, closest);
        const dRay = ray.origin.distanceTo(closest);
        if (dRay < bestDist && closest.distanceTo(tmpPt) < 0.28) {
          bestDist = dRay;
          bestHit = { kind, index, point: closest.clone(), isHeadshot: true, wasAlreadyDead: false };
          return;
        }
        // 2. Torso & legs check (sample 3 points up body)
        for (const hOff of [1.28, 0.85, 0.45]) {
          tmpPt.set(ex, ey + hOff, ez);
          ray.closestPointToPoint(tmpPt, closest);
          const dR = ray.origin.distanceTo(closest);
          if (dR < bestDist && closest.distanceTo(tmpPt) < 0.44) {
            bestDist = dR;
            bestHit = { kind, index, point: closest.clone(), isHeadshot: false, wasAlreadyDead: false };
            return;
          }
        }
      } else {
        // Shootable fallen corpse lying flat on ground along fallYaw!
        const fx = -Math.sin(fallYaw);
        const fz = -Math.cos(fallYaw);
        for (const along of [0.15, 0.65, 1.15, 1.55]) {
          tmpPt.set(ex + fx * along, ey + 0.18, ez + fz * along);
          ray.closestPointToPoint(tmpPt, closest);
          const dR = ray.origin.distanceTo(closest);
          if (dR < bestDist && closest.distanceTo(tmpPt) < 0.56) {
            bestDist = dR;
            bestHit = { kind, index, point: closest.clone(), isHeadshot: along > 1.3, wasAlreadyDead: true };
            return;
          }
        }
      }
    };

    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      // All 8 designated shopkeepers (salesmen), all 4 Station Conductors, and NPCs inside shops are 100% INVINCIBLE!
      if (this.isActorInvincible(a)) continue;
      testEntity('hero', i, a.position.x, a.position.y, a.position.z, a.alive, a.fallYaw);
    }
    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      if (c.state === 'station_aboard') continue;
      if (this.isPointInProtectedShop(c.x, c.z)) continue;
      testEntity('crowd', i, c.x, c.y, c.z, c.alive, c.fallYaw);
    }

    if (!bestHit) return null;

    if (bestHit.kind === 'hero') {
      const a = this.actors[bestHit.index];
      if (!a.alive) {
        a.twitchTimer = 0.24;
        return {
          hitPoint: bestHit.point,
          isHeadshot: bestHit.isHeadshot,
          killed: false,
          wasAlreadyDead: true,
          npcName: a.def.name,
          roleLabel: a.def.roleLabel,
          isHero: true,
        };
      }
      const dmg = bestHit.isHeadshot ? damageHead : damageBody;
      a.hp -= dmg;
      let killed = false;
      if (a.hp <= 0) {
        a.hp = 0;
        a.alive = false;
        a.fallProgress = 0;
        a.fallYaw = Math.atan2(-(ray.direction.x), -(ray.direction.z));
        killed = true;
        if (this.activeNpcId === a.def.id) this.closeDialogue();
      } else {
        a.twitchTimer = 0.16;
      }
      return {
        hitPoint: bestHit.point,
        isHeadshot: bestHit.isHeadshot,
        killed,
        wasAlreadyDead: false,
        npcName: a.def.name,
        roleLabel: a.def.roleLabel,
        isHero: true,
      };
    }

    const c = this.crowd[bestHit.index];
    if (!c.alive) {
      c.twitchTimer = 0.24;
      return {
        hitPoint: bestHit.point,
        isHeadshot: bestHit.isHeadshot,
        killed: false,
        wasAlreadyDead: true,
        npcName: c.name,
        roleLabel: `Townsperson · ${c.townName}`,
        isHero: false,
      };
    }
    const dmg = bestHit.isHeadshot ? damageHead : damageBody;
    c.hp -= dmg;
    let killed = false;
    if (c.hp <= 0) {
      c.hp = 0;
      c.alive = false;
      if (c.stationZoneIdx >= 0 && c.benchIdx >= 0) {
        this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
        c.benchSeat = null;
        c.benchIdx = -1;
      }
      c.state = 'dead';
      c.partnerIdx = -1;
      c.activeVenue = null;
      c.fallProgress = 0;
      c.fallYaw = Math.atan2(-ray.direction.x, -ray.direction.z);
      killed = true;
      if (this.activeNpcId === c.id) this.closeDialogue();
    } else {
      c.twitchTimer = 0.16;
      if (c.stationZoneIdx >= 0) {
        this.triggerStationFlee(c, ray.origin.x, ray.origin.z, 18);
      } else {
        c.state = 'flee';
        c.stateTimer = 18;
        const rLen = Math.hypot(ray.direction.x, ray.direction.z) || 1;
        c.fleeDirX = ray.direction.x / rLen;
        c.fleeDirZ = ray.direction.z / rLen;
        c.partnerIdx = -1;
        c.patrolLoopIdx = -1;
        c.pauseTimer = 0;
        c.stuckTimer = 0;
        c.activeVenue = null;
        c.indoorBoost = 0;
      }
    }
    return {
      hitPoint: bestHit.point,
      isHeadshot: bestHit.isHeadshot,
      killed,
      wasAlreadyDead: false,
      npcName: c.name,
      roleLabel: `Townsperson · ${c.townName}`,
      isHero: false,
    };
  }

  /**
   * Close-range unarmed melee punch hit detection against Hero NPCs and Crowd Citizens.
   * Zero per-frame heap allocations (reuses this.punchResult).
   * All 8 designated shopkeepers (salesmen), all 4 Station Conductors, and NPCs inside protected shops are 100% invincible.
   */
  performMeleePunchNpc(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    colliders?: ColliderRegistry
  ): NpcPunchResult {
    const res = this.punchResult;
    res.hit = false;
    res.knockedOut = false;
    res.invincibleHit = false;
    res.npcName = '';
    res.hitPos.set(0, 0, 0);

    let fx = forward.x;
    let fz = forward.z;
    const fLen = Math.hypot(fx, fz);
    if (fLen > 1e-4) {
      fx /= fLen;
      fz /= fLen;
    } else {
      fx = 0;
      fz = -1;
    }

    const MELEE_RANGE = 2.65;
    const MELEE_MAX_DY = 1.8;
    const MELEE_MIN_DOT = 0.35;
    const MELEE_DAMAGE = 34;

    let bestKind: 'hero' | 'crowd' | null = null;
    let bestIdx = -1;
    let bestDist = MELEE_RANGE + 0.001;

    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive) continue;
      const dx = a.position.x - origin.x;
      const dz = a.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) continue;
      if (Math.abs(a.position.y + 1.25 - origin.y) >= MELEE_MAX_DY) continue;
      if (dist >= 0.32) {
        const dot = (dx * fx + dz * fz) / dist;
        if (dot <= MELEE_MIN_DOT) continue;
      }
      bestDist = dist;
      bestKind = 'hero';
      bestIdx = i;
    }

    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      if (!c.alive || c.state === 'station_aboard') continue;
      const dx = c.x - origin.x;
      const dz = c.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) continue;
      if (Math.abs(c.y + 1.25 - origin.y) >= MELEE_MAX_DY) continue;
      if (dist >= 0.32) {
        const dot = (dx * fx + dz * fz) / dist;
        if (dot <= MELEE_MIN_DOT) continue;
      }
      bestDist = dist;
      bestKind = 'crowd';
      bestIdx = i;
    }

    if (bestKind === null || bestIdx < 0) {
      return res;
    }

    if (bestKind === 'hero') {
      const a = this.actors[bestIdx];
      res.hit = true;
      res.npcName = a.def.name;
      res.hitPos.set(a.position.x, a.position.y + 1.35, a.position.z);
      if (this.isActorInvincible(a)) {
        res.invincibleHit = true;
        res.knockedOut = false;
        return res;
      }
      a.hp -= MELEE_DAMAGE;
      a.twitchTimer = 0.55;
      // Safe physical knockback away from Silas
      const kx = a.position.x + fx * 0.65;
      const kz = a.position.z + fz * 0.65;
      let rx = kx;
      let rz = kz;
      if (colliders) {
        const cr = colliders.resolve(kx, kz, 0.45, a.position.y);
        rx = cr.x;
        rz = cr.z;
      }
      if (waterDepthAt(rx, rz, a.position.y) <= 0.72 && !this.isOnRailTrack(rx, rz)) {
        a.position.x = rx;
        a.position.z = rz;
        a.position.y = groundHeightAt(rx, rz, a.position.y + 0.55) + (a.def.indoorFloorBoost ?? 0);
      }
      if (a.hp <= 0) {
        a.hp = 0;
        a.alive = false;
        a.fallProgress = 0;
        a.fallYaw = Math.atan2(-fx, -fz);
        if (this.activeNpcId === a.def.id) this.closeDialogue();
        res.knockedOut = true;
      } else if (a.def.role === 'sheriff') {
        a.alertTimer = 10;
        a.alertTargetX = origin.x;
        a.alertTargetZ = origin.z;
      } else {
        a.fleeDirX = fx;
        a.fleeDirZ = fz;
        a.fleeTimer = 11 + (bestIdx % 5);
      }
      this.alertGunfire(a.position.x, a.position.z, false);
      return res;
    }

    const c = this.crowd[bestIdx];
    res.hit = true;
    res.npcName = c.name;
    res.hitPos.set(c.x, c.y + 1.35, c.z);
    if (this.isPointInProtectedShop(c.x, c.z)) {
      res.invincibleHit = true;
      res.knockedOut = false;
      return res;
    }
    c.hp -= MELEE_DAMAGE;
    c.twitchTimer = 0.55;
    c.wasVirtual = false;

    // Safe physical knockback away from Silas
    const kx = c.x + fx * 0.72;
    const kz = c.z + fz * 0.72;
    let rx = kx;
    let rz = kz;
    if (colliders) {
      const cr = colliders.resolve(kx, kz, 0.42, c.y);
      rx = cr.x;
      rz = cr.z;
    }
    if (c.stationZoneIdx >= 0) {
      const zRef = this.stationZones[c.stationZoneIdx];
      if (zRef && !c.stationFleeOffRamp) {
        this.clampToStationPlatform(zRef, c.platformSide, rx, rz, this.tmpPos);
        rx = this.tmpPos.x;
        rz = this.tmpPos.z;
      }
      c.x = rx;
      c.z = rz;
      c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
    } else if (waterDepthAt(rx, rz, c.y) <= 0.72 && !this.isOnRailTrack(rx, rz)) {
      c.x = rx;
      c.z = rz;
      c.y = groundHeightAt(c.x, c.z, c.y + 0.55) + c.indoorBoost;
    }

    if (c.hp <= 0) {
      c.hp = 0;
      c.alive = false;
      if (c.stationZoneIdx >= 0 && c.benchIdx >= 0) {
        this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
        c.benchSeat = null;
        c.benchIdx = -1;
      }
      c.state = 'dead';
      c.partnerIdx = -1;
      c.activeVenue = null;
      c.fallProgress = 0.12;
      c.fallYaw = Math.atan2(-fx, -fz);
      if (this.activeNpcId === c.id) this.closeDialogue();
      res.knockedOut = true;
    } else if (c.stationZoneIdx >= 0) {
      this.triggerStationFlee(c, origin.x, origin.z, 13);
    } else {
      c.state = 'flee';
      c.stateTimer = 13;
      c.fleeDirX = fx;
      c.fleeDirZ = fz;
      c.partnerIdx = -1;
      c.patrolLoopIdx = -1;
      c.pauseTimer = 0;
      c.stuckTimer = 0;
      c.activeVenue = null;
      c.indoorBoost = 0;
    }
    this.syncCrowdInstanceMatrix(bestIdx);
    for (let k = 0; k < this.crowdInsts.length; k++) {
      this.crowdInsts[k].instanceMatrix.needsUpdate = true;
    }
    this.alertGunfire(c.x, c.z, false);
    return res;
  }

  findNearbyNpc(
    px: number,
    pz: number,
    maxDist = 4.6
  ): {
    id: string;
    name: string;
    roleLabel: string;
    role?: NpcRole;
    shopKind?: DesignatedShopKind;
    shopName?: string;
    promptHint?: string;
  } | null {
    let bestHero: NpcActor | null = null;
    let bestD = maxDist;
    for (const a of this.actors) {
      if (!a.alive || a.fleeTimer > 0) continue;
      const d = Math.hypot(px - a.position.x, pz - a.position.z);
      if (d < bestD) {
        bestD = d;
        bestHero = a;
      }
    }
    if (bestHero) {
      const d = bestHero.def;
      const promptHint =
        d.role === 'conductor'
          ? '[E] Talk to Station Conductor (Buy Ticket · $12)'
          : d.shopKind && d.shopName
          ? `[E] Talk to ${d.name} (${d.shopName})`
          : undefined;
      return {
        id: d.id,
        name: d.name,
        roleLabel: d.roleLabel,
        role: d.role,
        shopKind: d.shopKind,
        shopName: d.shopName,
        promptHint,
      };
    }

    // Also allow greeting ANY living calm town crowd citizen or station passenger (100% active within draw distance)!
    let bestCrowd: CrowdCitizen | null = null;
    let bestCD = Math.min(3.4, maxDist);
    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      if (!c.alive || c.state === 'flee' || c.state === 'station_aboard') continue;
      const d = Math.hypot(px - c.x, pz - c.z);
      if (d < bestCD) {
        bestCD = d;
        bestCrowd = c;
      }
    }
    if (bestCrowd) {
      const activity =
        bestCrowd.state === 'station_sit'
          ? 'Seated at Station'
          : bestCrowd.state === 'station_board'
          ? 'Boarding Express'
          : bestCrowd.state === 'station_wait' || bestCrowd.state === 'station_stroll'
          ? 'Waiting on Platform'
          : bestCrowd.state === 'converse'
          ? 'Chatting'
          : bestCrowd.state === 'mingle'
          ? 'Mingling'
          : bestCrowd.state === 'shelter'
          ? 'Taking Shelter'
          : bestCrowd.state === 'patrol'
          ? 'Walking the Boardwalk'
          : bestCrowd.state === 'visit_venue' && bestCrowd.activeVenue
          ? `Visiting ${bestCrowd.activeVenue.name}`
          : 'Strolling';
      return {
        id: bestCrowd.id,
        name: bestCrowd.name,
        roleLabel: `${activity} · ${bestCrowd.townName}`,
      };
    }
    return null;
  }

  openDialogue(npcId: string) {
    this.activeNpcId = npcId;
    this.customReplyText = null;
  }

  closeDialogue() {
    this.activeNpcId = null;
    this.customReplyText = null;
  }

  getActiveDialogueView(): ActiveDialogueView | null {
    if (!this.activeNpcId) return null;
    const actor = this.actors.find((a) => a.def.id === this.activeNpcId);
    if (!actor) {
      // Dynamic Crowd Citizen Dialogue (personality-flavored + voiced "Where's the nearest gun store?" option!)
      const citizen = this.crowd.find((c) => c.id === this.activeNpcId);
      if (!citizen) return null;
      const personalityLabel = citizen.personality.charAt(0).toUpperCase() + citizen.personality.slice(1);
      return {
        npcId: citizen.id,
        npcName: citizen.name,
        npcRole: `${personalityLabel} Resident · ${citizen.townName}`,
        text: this.customReplyText ?? `“${citizen.line}”`,
        options: [
          { id: 'ask_gun_store', label: "Where's the nearest gun store?", tag: 'Directions' },
          { id: 'greet_tip', label: 'Ask About Hidden Relics & Town Sites', tag: 'Exploration' },
          { id: 'close', label: 'Tip Hat & Ride On' },
        ],
      };
    }

    const options: DialogueOptionView[] = [];
    if (actor.def.shopKind && actor.def.shopName) {
      const shopActionLabel =
        actor.def.shopKind === 'gunsmith'
          ? `Browse ${actor.def.shopName} (Weapons & Ammo)`
          : actor.def.shopKind === 'general'
          ? `Browse ${actor.def.shopName} (Provisions & Tonics)`
          : actor.def.shopKind === 'stable'
          ? `Browse ${actor.def.shopName} (Horses & Livery)`
          : `Open ${actor.def.shopName} (Grooming & Hats)`;
      const shopTag =
        actor.def.shopKind === 'gunsmith'
          ? 'Gunsmith'
          : actor.def.shopKind === 'general'
          ? 'General Store'
          : actor.def.shopKind === 'stable'
          ? 'Livery Stable'
          : 'Barber';
      options.push({ id: 'open_designated_shop', label: shopActionLabel, tag: shopTag });
    }
    if (actor.def.role === 'barkeep') {
      options.push({ id: 'drink', label: 'Order a Frontier Whiskey', tag: '+Dead Eye & Health' });
    }
    if (actor.def.role === 'dealer' || actor.def.role === 'pianist') {
      options.push({ id: 'open_cards', label: 'Play Saloon Blackjack Cards', tag: 'Wager $15' });
    }
    if (actor.def.role === 'innkeeper') {
      options.push({ id: 'rest_dawn', label: 'Rent a Room & Rest Until Dawn', tag: 'Full Restore' });
      options.push({ id: 'rest_golden', label: 'Rest Until Golden Hour', tag: 'Full Restore' });
    }
    if (actor.def.role === 'conductor') {
      options.push({ id: 'buy_ticket', label: 'Buy Frontier Rail Ticket ($12)', tag: '$12' });
    }
    if (actor.def.shopKind !== 'gunsmith') {
      options.push({ id: 'ask_gun_store', label: "Where's the nearest gun store?", tag: 'Directions' });
    }
    options.push({
      id: 'rumor',
      label: 'Ask for Frontier Rumors & Directions',
      tag: actor.def.rumorWaypoint ? `Marks ${actor.def.rumorWaypoint.label}` : 'Lore',
    });
    options.push({ id: 'close', label: 'Tip Hat & Leave' });

    return {
      npcId: actor.def.id,
      npcName: actor.def.name,
      npcRole: actor.def.roleLabel,
      text: this.customReplyText ?? actor.def.greeting,
      options,
    };
  }

  selectDialogueOption(optionId: string): NpcDialogueEffect {
    if (optionId === 'close') {
      this.closeDialogue();
      return { kind: 'close' };
    }
    if (optionId === 'ask_gun_store') {
      const activeActor = this.actors.find((a) => a.def.id === this.activeNpcId);
      if (activeActor) {
        const res = buildGunStoreDirections(activeActor.position.x, activeActor.position.z, activeActor.personality);
        this.customReplyText = res.text;
        return {
          kind: 'waypoint',
          voiceLine: 'ask_gun_store',
          waypoint: res.waypoint,
          replyText: this.customReplyText,
        };
      }
      const citizen = this.crowd.find((c) => c.id === this.activeNpcId);
      if (citizen) {
        const res = buildGunStoreDirections(citizen.x, citizen.z, citizen.personality);
        this.customReplyText = res.text;
        return {
          kind: 'waypoint',
          voiceLine: 'ask_gun_store',
          waypoint: res.waypoint,
          replyText: this.customReplyText,
        };
      }
    }
    if (optionId === 'greet_tip') {
      this.customReplyText =
        '“Check the 100% Compendium tab on your Frontier Map [M]—every saloon, inn, barber, and gold relic counts toward mastering Red Mesa!”';
      return { kind: 'bond_tip', replyText: this.customReplyText };
    }

    const actor = this.actors.find((a) => a.def.id === this.activeNpcId);
    if (!actor) {
      this.closeDialogue();
      return { kind: 'close' };
    }

    if (optionId === 'drink') {
      this.customReplyText =
        '“There you go—straight from the oak cask. Should steady your trigger hand and warm your bones.”';
      return { kind: 'heal_drink', replyText: this.customReplyText };
    }
    if (optionId === 'open_cards') {
      this.closeDialogue();
      return { kind: 'open_cards' };
    }
    if (optionId === 'barber_beard') {
      this.customReplyText = '“Sharpest full frontier beard in the territory, Silas. Lookin’ mighty distinguished.”';
      return { kind: 'barber_style', barberAppearance: { beard: 'full_beard' } };
    }
    if (optionId === 'barber_stache') {
      this.customReplyText = '“Hot towel and a crisp handlebar mustache—ready for the poker table!”';
      return { kind: 'barber_style', barberAppearance: { beard: 'mustache' } };
    }
    if (optionId === 'barber_tan_hat') {
      this.customReplyText = '“A sun-bleached rancher Stetson—keeps the canyon glare right out of your eyes.”';
      return { kind: 'barber_style', barberAppearance: { hat: 'tan_rancher' } };
    }
    if (optionId === 'barber_cavalry') {
      this.customReplyText = '“Clean shave and a Cavalry slouch hat with brass band. Suits you well!”';
      return { kind: 'barber_style', barberAppearance: { beard: 'clean', hat: 'cavalry' } };
    }
    if (optionId === 'rest_dawn') {
      this.customReplyText = '“Slept like a stone, eh? Fresh coffee’s on the stove and your horse is fed outside.”';
      return { kind: 'rest_inn', timeOfDay: 'dawn', replyText: this.customReplyText };
    }
    if (optionId === 'rest_golden') {
      this.customReplyText = '“Rested till golden hour—the mesas are glowing outside. Safe riding, Silas.”';
      return { kind: 'rest_inn', timeOfDay: 'golden', replyText: this.customReplyText };
    }
    if (optionId === 'buy_ticket') {
      this.customReplyText = '“One Western Pacific Frontier Rail Ticket—step aboard Coach #4 at the platform whenever the express halts!”';
      return { kind: 'buy_ticket', ticketPrice: 12, replyText: this.customReplyText };
    }
    if (optionId === 'open_designated_shop' && actor.def.shopKind && actor.def.shopName) {
      this.closeDialogue();
      return {
        kind: 'open_shop',
        shopKind: actor.def.shopKind,
        shopName: actor.def.shopName,
        shopTab: actor.def.shopKind === 'stable' ? 'horses' : 'weapons',
      };
    }
    if (optionId === 'rumor') {
      this.customReplyText = `“${actor.def.rumor}”`;
      if (actor.def.rumorWaypoint) {
        return { kind: 'waypoint', waypoint: actor.def.rumorWaypoint, replyText: this.customReplyText };
      }
      return { kind: 'bond_tip', replyText: this.customReplyText };
    }

    this.closeDialogue();
    return { kind: 'close' };
  }

  getRadarDots(): NpcRadarDot[] {
    let count = 0;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive) continue;
      let dot = this.radarDotsCache[count];
      if (!dot) {
        dot = { id: a.def.id, x: a.position.x, z: a.position.z, role: a.def.role };
        this.radarDotsCache[count] = dot;
      } else {
        dot.id = a.def.id;
        dot.x = a.position.x;
        dot.z = a.position.z;
        dot.role = a.def.role;
      }
      count++;
    }
    this.radarDotsCache.length = count;
    return this.radarDotsCache;
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    colliders?: ColliderRegistry,
    stoppedDoors: StoppedTrainDoorSpot[] = [],
    worldCtx?: NpcWorldContext
  ): { playPianoNote: boolean; nearPianist: boolean } {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (safeDt <= 0) {
      this.updateResult.playPianoNote = false;
      this.updateResult.nearPianist = false;
      return this.updateResult;
    }

    const dayTimeHours = worldCtx ? ((worldCtx.dayTimeHours % 24) + 24) % 24 : 11;
    const weather: WeatherType = worldCtx?.weather ?? 'clear';
    const gunshotPos = worldCtx?.gunshotPos ?? null;
    const wagonPositions = worldCtx?.wagonPositions;
    const wagonCount = wagonPositions ? wagonPositions.length : 0;

    const isStorm = weather === 'rain' || weather === 'dust';
    const wasStorm = this.lastWeather === 'rain' || this.lastWeather === 'dust';
    const isNight = dayTimeHours >= 21.8 || dayTimeHours < 5.5;
    const isMorning = dayTimeHours >= 5.5 && dayTimeHours < 11.5;

    // Smoothly nudge crowds when weather shifts between clear/overcast and rain/dust storms
    if (isStorm !== wasStorm) {
      for (let i = 0; i < this.crowd.length; i++) {
        const c = this.crowd[i];
        if (!c.alive || c.state === 'flee' || c.state === 'station_aboard' || c.state === 'station_board') continue;
        if (isStorm) {
          if (c.state === 'stroll' || c.state === 'patrol' || c.state === 'mingle' || c.state === 'converse') {
            const cap = 0.5 + (i % 7) * 0.65;
            if (c.stateTimer > cap) c.stateTimer = cap;
            c.pauseTimer = 0;
          } else if (c.state === 'station_stroll' || c.state === 'station_wait') {
            const cap = 0.6 + (i % 5) * 0.55;
            if (c.stateTimer > cap) c.stateTimer = cap;
          }
        } else if (c.state === 'shelter') {
          const cap = 0.9 + (i % 6) * 0.7;
          if (c.stateTimer > cap) c.stateTimer = cap;
        }
      }
      this.lastWeather = weather;
    }

    // Realistic gunshot reaction driven by worldCtx.gunshotPos (age < 6s):
    // Nearby calm NPCs flee away from the shot while strictly grounded & rail-safe, then calm back down!
    const hasActiveShot = gunshotPos !== null && gunshotPos.age >= 0 && gunshotPos.age < 6.0;
    const isFreshShot = hasActiveShot && (gunshotPos.age < this.lastGunshotAge - 0.02 || this.lastGunshotAge >= 6.0);
    if (hasActiveShot && (isFreshShot || gunshotPos.age < 1.25)) {
      const shotX = gunshotPos.x;
      const shotZ = gunshotPos.z;
      const crowdPanicR = 68;
      const crowdPanicRSq = crowdPanicR * crowdPanicR;
      for (let i = 0; i < this.crowd.length; i++) {
        const c = this.crowd[i];
        if (!c.alive || c.state === 'station_aboard') continue;
        if (c.state === 'flee' && !isFreshShot) continue;
        const dx = c.x - shotX;
        const dz = c.z - shotZ;
        const dSq = dx * dx + dz * dz;
        const pScale = c.personality === 'nervous' ? 1.35 : c.personality === 'stoic' ? 0.78 : 1.0;
        if (dSq >= crowdPanicRSq * pScale * pScale) continue;
        const fleeDur = (8.5 + (i % 7) * 1.1) * (c.personality === 'nervous' ? 1.3 : c.personality === 'stoic' ? 0.8 : 1.0);
        if (c.stationZoneIdx >= 0) {
          this.triggerStationFlee(c, shotX, shotZ, fleeDur);
        } else {
          const dist = Math.sqrt(dSq);
          const ang = dist > 0.2 ? Math.atan2(dz, dx) : (i * 1.37) % (Math.PI * 2);
          const spread = ((i % 9) - 4) * 0.095;
          c.fleeDirX = Math.cos(ang + spread);
          c.fleeDirZ = Math.sin(ang + spread);
          c.state = 'flee';
          c.stateTimer = fleeDur;
          c.partnerIdx = -1;
          c.patrolLoopIdx = -1;
          c.pauseTimer = 0;
          c.stuckTimer = 0;
          c.activeVenue = null;
          c.indoorBoost = 0;
        }
      }

      const heroPanicR = 56;
      const heroPanicRSq = heroPanicR * heroPanicR;
      for (let i = 0; i < this.actors.length; i++) {
        const a = this.actors[i];
        if (!a.alive) continue;
        if (a.def.shopKind || a.def.role === 'conductor') continue; // Shopkeepers & station conductors remain safely at their posts!
        if ((a.fleeTimer > 0 || a.alertTimer > 0) && !isFreshShot) continue;
        const dx = a.position.x - shotX;
        const dz = a.position.z - shotZ;
        const dSq = dx * dx + dz * dz;
        if (dSq >= heroPanicRSq) continue;
        if (this.activeNpcId === a.def.id) this.closeDialogue();
        if (a.def.role === 'sheriff') {
          a.alertTimer = 9.0 + (i % 4);
          a.alertTargetX = shotX;
          a.alertTargetZ = shotZ;
        } else {
          const dist = Math.sqrt(dSq);
          const ang = dist > 0.2 ? Math.atan2(dz, dx) : a.heading + Math.PI;
          a.fleeDirX = Math.cos(ang);
          a.fleeDirZ = Math.sin(ang);
          a.fleeTimer = 8.0 + (i % 5) * 1.1;
        }
      }
    }
    this.lastGunshotAge = gunshotPos ? gunshotPos.age : 999;

    let nearPianist = false;
    const frameTick = this.crowdFrameCounter++;

    // 1. Update Hero Articulated NPCs (Patrols, Role Idle Gestures, Player Gaze, Lawman Vigilance, Fleeing & Corpse Pose)
    for (let ai = 0; ai < this.actors.length; ai++) {
      const a = this.actors[ai];
      if (a.twitchTimer > 0) a.twitchTimer = Math.max(0, a.twitchTimer - safeDt);
      if (a.interactTimer > 0) a.interactTimer = Math.max(0, a.interactTimer - safeDt);
      a.group.visible = true;

      if (!a.alive) {
        if (a.fallProgress < 1) {
          a.fallProgress = Math.min(1, a.fallProgress + safeDt * 3.1);
        }
        const twitch = a.twitchTimer > 0 ? Math.sin(a.twitchTimer * 65) * 0.16 : 0;
        a.group.position.set(
          a.position.x,
          groundHeightAt(a.position.x, a.position.z) + (a.def.indoorFloorBoost ?? 0) + 0.16 * (1 - a.fallProgress) + 0.12,
          a.position.z
        );
        a.group.rotation.order = 'YXZ';
        a.group.rotation.set(-a.fallProgress * (Math.PI * 0.48) + twitch, a.fallYaw, twitch * 0.6);
        a.leftArm.rotation.set(-0.6 + twitch, 0, -0.5);
        a.rightArm.rotation.set(-0.4 - twitch, 0, 0.55);
        continue;
      }

      const dxP = playerPos.x - a.position.x;
      const dzP = playerPos.z - a.position.z;
      const distP = Math.hypot(dxP, dzP);

      // Panicked Fleeing / Cowering for Hero NPCs when gunfire erupts!
      if (a.fleeTimer > 0) {
        a.fleeTimer = Math.max(0, a.fleeTimer - safeDt);
        a.torso.rotation.z = 0;
        a.head.rotation.y = 0;
        a.head.rotation.x = 0.18;
        if (a.def.indoorFloorBoost && a.def.role !== 'pianist') {
          // Indoor shopkeepers/barkeeps crouch/cower safely behind counters
          a.torso.position.y = 0.64;
          a.leftArm.rotation.set(2.25, 0, -0.35);
          a.rightArm.rotation.set(2.25, 0, 0.35);
          a.group.position.set(a.position.x, a.position.y, a.position.z);
          a.group.rotation.set(0, a.heading, 0);
          continue;
        }
        const runSpd = 4.2;
        const nx = a.position.x + a.fleeDirX * runSpd * safeDt;
        const nz = a.position.z + a.fleeDirZ * runSpd * safeDt;
        let rx = nx;
        let rz = nz;
        let rHit = false;
        if (colliders) {
          const res = colliders.resolve(nx, nz, 0.45, a.position.y);
          rx = res.x;
          rz = res.z;
          rHit = res.hit;
        }
        const deepWater = waterDepthAt(rx, rz, a.position.y) > 0.75;
        const onRails = this.isOnRailTrack(rx, rz);
        const candY = groundHeightAt(rx, rz, a.position.y + 0.55);
        const steepJump = Math.abs(candY - a.position.y) > 1.35;
        if (rHit || deepWater || onRails || steepJump) {
          const blockedHard = deepWater || onRails || steepJump || Math.hypot(rx - a.position.x, rz - a.position.z) < runSpd * safeDt * 0.22;
          this.slideFleeDirection(
            a.fleeDirX,
            a.fleeDirZ,
            nx,
            nz,
            rx,
            rz,
            ai % 2 === 0 ? 1 : -1,
            blockedHard,
            this.tmpSlide
          );
          a.fleeDirX = this.tmpSlide.x;
          a.fleeDirZ = this.tmpSlide.z;
        }
        if (!deepWater && !onRails && !steepJump) {
          a.position.x = rx;
          a.position.z = rz;
          a.position.y = candY;
        } else {
          a.position.y = groundHeightAt(a.position.x, a.position.z, a.position.y + 0.55);
        }
        const targetHeading = Math.atan2(-a.fleeDirX, -a.fleeDirZ);
        a.heading = turnHeadingToward(a.heading, targetHeading, 9.0, safeDt);
        a.walkPhase += safeDt * 11.5;
        const swing = Math.sin(a.walkPhase) * 0.85;
        a.leftLeg.rotation.x = swing;
        a.rightLeg.rotation.x = -swing;
        a.leftShin.rotation.x = -Math.max(0, -swing * 0.85) - 0.12;
        a.rightShin.rotation.x = -Math.max(0, swing * 0.85) - 0.12;
        a.leftArm.rotation.x = 1.65 + swing * 0.55;
        a.rightArm.rotation.x = 1.65 - swing * 0.55;
        a.torso.position.y = 0.94 + Math.abs(Math.cos(a.walkPhase)) * 0.06;
        a.group.position.set(a.position.x, a.position.y, a.position.z);
        a.group.rotation.set(0, a.heading, 0);
        continue;
      }

      // Ragtime Saloon Pianists (keep hands dancing on ivory keys, glance toward Silas when he steps right up!)
      if (a.def.role === 'pianist') {
        if (distP < 13) nearPianist = true;
        a.torso.position.y = 0.62;
        a.torso.rotation.z = Math.sin(elapsed * 4.2 + ai) * 0.1;
        a.head.rotation.x = Math.sin(elapsed * 8.4 + ai) * 0.12;
        let targetHeadYaw = Math.sin(elapsed * 1.4 + ai) * 0.1;
        if (distP < 4.5 && distP > 0.2) {
          const relYaw = wrapAngleDelta(Math.atan2(-dxP, -dzP), a.heading);
          targetHeadYaw = THREE.MathUtils.clamp(relYaw, -0.75, 0.75);
        }
        a.headYaw += (targetHeadYaw - a.headYaw) * Math.min(1, safeDt * 5.0);
        a.head.rotation.y = a.headYaw;
        a.leftArm.rotation.x = 1.15 + Math.sin(elapsed * 13.5 + ai) * 0.24;
        a.rightArm.rotation.x = 1.15 + Math.cos(elapsed * 15.2 + ai) * 0.26;
        a.group.position.set(a.position.x, a.position.y, a.position.z);
        a.group.rotation.set(0, a.heading, 0);
        continue;
      }

      // Vigilant Lawman stance when nearby gunfire erupts
      if (a.alertTimer > 0 && a.def.role === 'sheriff') {
        a.alertTimer = Math.max(0, a.alertTimer - safeDt);
        const lookHeading = Math.atan2(-(a.alertTargetX - a.position.x), -(a.alertTargetZ - a.position.z));
        a.heading = turnHeadingToward(a.heading, lookHeading, 7.5, safeDt);
        a.leftLeg.rotation.x *= 0.85;
        a.rightLeg.rotation.x *= 0.85;
        a.leftShin.rotation.x *= 0.85;
        a.rightShin.rotation.x *= 0.85;
        a.torso.position.y = 0.93 + Math.sin(elapsed * 3.0) * 0.008;
        a.torso.rotation.z = 0;
        a.rightArm.rotation.x = 0.35 + Math.sin(elapsed * 2.2) * 0.04; // hand hovering near holster
        a.leftArm.rotation.x = 0.14;
        a.head.rotation.y = Math.sin(elapsed * 1.9) * 0.24;
        a.head.rotation.x = -0.04;
        a.group.position.set(a.position.x, a.position.y, a.position.z);
        a.group.rotation.set(0, a.heading, 0);
        continue;
      }

      const breath = Math.sin(elapsed * 2.0 + ai * 1.7) * 0.011;
      const sway = Math.sin(elapsed * 0.85 + ai * 2.3) * 0.022;
      const activelyTalking = this.activeNpcId === a.def.id || a.interactTimer > 0;
      const talkingOrClose = activelyTalking || distP < 4.8;
      const distHome = Math.hypot(a.homeX - a.position.x, a.homeZ - a.position.z);
      const needsReturnHome = !a.def.indoorFloorBoost && (!a.def.patrolPoints || a.def.patrolPoints.length <= 1) && distHome > 1.4;

      if (talkingOrClose) {
        const desiredHeading = Math.atan2(-dxP, -dzP);
        a.heading = turnHeadingToward(a.heading, desiredHeading, 6.2, safeDt);
        a.headYaw += (0 - a.headYaw) * Math.min(1, safeDt * 7.0);
        a.leftLeg.rotation.x *= 0.85;
        a.rightLeg.rotation.x *= 0.85;
        a.leftShin.rotation.x *= 0.85;
        a.rightShin.rotation.x *= 0.85;
        a.torso.position.y = 0.94 + breath;
        a.torso.rotation.z = sway * 0.5;
        a.head.rotation.y = a.headYaw;
        if (activelyTalking) {
          a.rightArm.rotation.x = 0.45 + Math.sin(elapsed * 5.2) * 0.22;
          a.leftArm.rotation.x = 0.2 + Math.cos(elapsed * 4.1) * 0.14;
          a.head.rotation.x = Math.sin(elapsed * 3.8) * 0.08;
        } else {
          a.rightArm.rotation.x *= 0.86;
          a.leftArm.rotation.x *= 0.86;
          a.head.rotation.x = Math.sin(elapsed * 2.1 + ai) * 0.035;
        }
      } else if ((a.def.patrolPoints && a.def.patrolPoints.length > 1) || needsReturnHome) {
        if (!needsReturnHome && a.waitTimer > 0) {
          a.waitTimer -= safeDt;
          a.leftLeg.rotation.x *= 0.85;
          a.rightLeg.rotation.x *= 0.85;
          a.leftShin.rotation.x *= 0.85;
          a.rightShin.rotation.x *= 0.85;
          a.torso.position.y = 0.94 + breath;
          a.torso.rotation.z = sway;

          // Subtle role-specific pause gesture (checking pocket watch for conductor, scanning street for sheriff, etc.)
          a.idleActionTimer -= safeDt;
          if (a.idleActionTimer <= 0) {
            a.idleActionKind = (a.idleActionKind + 1) % 3;
            a.idleActionTimer = 3.5 + ((ai * 1.3 + elapsed * 0.1) % 4.0);
          }
          if (a.def.role === 'conductor' && a.idleActionKind === 1) {
            a.leftArm.rotation.x += (0.85 - a.leftArm.rotation.x) * Math.min(1, safeDt * 5);
            a.rightArm.rotation.x *= 0.88;
            a.headPitch += (0.24 - a.headPitch) * Math.min(1, safeDt * 5);
          } else if (a.def.role === 'sheriff' && a.idleActionKind === 1) {
            a.rightArm.rotation.x += (0.26 - a.rightArm.rotation.x) * Math.min(1, safeDt * 5);
            a.leftArm.rotation.x *= 0.88;
            a.headPitch += (-0.03 - a.headPitch) * Math.min(1, safeDt * 5);
          } else {
            a.leftArm.rotation.x *= 0.88;
            a.rightArm.rotation.x *= 0.88;
            a.headPitch += (0 - a.headPitch) * Math.min(1, safeDt * 5);
          }

          let targetHeadYaw = Math.sin(elapsed * 0.75 + ai * 2.1) * 0.28;
          if (distP < 9.5 && distP > 0.2) {
            const rel = wrapAngleDelta(Math.atan2(-dxP, -dzP), a.heading);
            if (Math.abs(rel) < 1.25) targetHeadYaw = THREE.MathUtils.clamp(rel, -0.72, 0.72);
          }
          a.headYaw += (targetHeadYaw - a.headYaw) * Math.min(1, safeDt * 5.0);
          a.head.rotation.y = a.headYaw;
          a.head.rotation.x = a.headPitch;
        } else {
          // Determine next safe patrol target (during rain/dust storms, prefer staying near home waypoint 0!)
          let tx = a.homeX;
          let tz = a.homeZ;
          if (!needsReturnHome && a.def.patrolPoints) {
            const wp = a.def.patrolPoints[isStorm ? 0 : a.patrolIndex];
            tx = wp[0];
            tz = wp[1];
          }
          const dx = tx - a.position.x;
          const dz = tz - a.position.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.75) {
            if (!needsReturnHome && a.def.patrolPoints) {
              if (!isStorm) {
                a.patrolIndex = (a.patrolIndex + 1) % a.def.patrolPoints.length;
              }
              a.waitTimer = isStorm ? 5.5 + Math.random() * 3.5 : isNight ? 4.0 + Math.random() * 4.5 : 2.5 + Math.random() * 4.0;
            } else {
              a.heading = turnHeadingToward(a.heading, a.homeHeading, 4.0, safeDt);
            }
          } else {
            let dirX = dx / d;
            let dirZ = dz / d;
            // Polite wagon avoidance for outdoor patrolling Hero NPCs
            for (let wi = 0; wi < wagonCount; wi++) {
              const w = wagonPositions![wi];
              const wdx = a.position.x - w.x;
              const wdz = a.position.z - w.z;
              const wDistSq = wdx * wdx + wdz * wdz;
              if (wDistSq < 5.0 * 5.0 && wDistSq > 0.01) {
                const wDist = Math.sqrt(wDistSq);
                const push = (5.0 - wDist) / 5.0;
                dirX += (wdx / wDist) * push * 1.4;
                dirZ += (wdz / wDist) * push * 1.4;
              }
            }
            const dirLen = Math.hypot(dirX, dirZ) || 1;
            dirX /= dirLen;
            dirZ /= dirLen;

            const speed = isStorm ? 1.32 : isNight ? 0.86 : 1.06;
            const nx = a.position.x + dirX * speed * safeDt;
            const nz = a.position.z + dirZ * speed * safeDt;
            let rx = nx;
            let rz = nz;
            if (colliders) {
              const res = colliders.resolve(nx, nz, 0.42, a.position.y);
              rx = res.x;
              rz = res.z;
            }
            const deepWater = waterDepthAt(rx, rz, a.position.y) > 0.75;
            const onRails = this.isOnRailTrack(rx, rz);
            if (!deepWater && !onRails) {
              a.position.x = rx;
              a.position.z = rz;
            }
            a.position.y = groundHeightAt(a.position.x, a.position.z, a.position.y + 0.55) + (a.def.indoorFloorBoost ?? 0);
            const desiredHeading = Math.atan2(-dirX, -dirZ);
            a.heading = turnHeadingToward(a.heading, desiredHeading, 5.5, safeDt);

            a.walkPhase += safeDt * (3.8 + speed * 1.3);
            const swing = Math.sin(a.walkPhase) * 0.45;
            a.leftLeg.rotation.x = swing;
            a.rightLeg.rotation.x = -swing;
            a.leftShin.rotation.x = -Math.max(0, -swing * 0.75) - Math.abs(swing) * 0.14;
            a.rightShin.rotation.x = -Math.max(0, swing * 0.75) - Math.abs(swing) * 0.14;
            a.leftArm.rotation.x = -swing * 0.65;
            a.rightArm.rotation.x = swing * 0.65;
            a.torso.position.y = 0.94 + Math.abs(swing) * 0.032;
            a.torso.rotation.z = 0;

            let targetHeadYaw = 0;
            if (distP < 9.0 && distP > 0.2) {
              const rel = wrapAngleDelta(Math.atan2(-dxP, -dzP), a.heading);
              if (Math.abs(rel) < 1.15) targetHeadYaw = THREE.MathUtils.clamp(rel, -0.65, 0.65);
            }
            a.headYaw += (targetHeadYaw - a.headYaw) * Math.min(1, safeDt * 5.0);
            a.head.rotation.y = a.headYaw;
            a.head.rotation.x = isStorm ? 0.14 : 0;
          }
        }
      } else {
        // Stationary Hero NPCs (barkeeps, barbers, dealers, innkeepers): rich breathing, periodic role gestures & player glance!
        a.heading = turnHeadingToward(a.heading, a.homeHeading, 2.8, safeDt);
        a.torso.position.y = 0.94 + breath;
        a.torso.rotation.z = sway;
        a.leftLeg.rotation.x *= 0.85;
        a.rightLeg.rotation.x *= 0.85;
        a.leftShin.rotation.x *= 0.85;
        a.rightShin.rotation.x *= 0.85;

        a.idleActionTimer -= safeDt;
        if (a.idleActionTimer <= 0) {
          a.idleActionKind = (a.idleActionKind + 1) % 3;
          a.idleActionTimer = 4.2 + ((ai * 1.7 + elapsed * 0.13) % 5.0);
        }

        let targetArmL = 0.05;
        let targetArmR = 0.05;
        let targetHeadPitch = 0;
        if (a.idleActionKind === 1) {
          if (a.def.role === 'barkeep') {
            // Wiping mahogany bar / pouring whiskey
            targetArmR = 0.58 + Math.sin(elapsed * 4.2 + ai) * 0.22;
            targetArmL = 0.28 + Math.cos(elapsed * 2.4 + ai) * 0.08;
            targetHeadPitch = 0.12;
          } else if (a.def.role === 'dealer') {
            // Shuffling & dealing cards over the felt table
            targetArmL = 0.52 + Math.sin(elapsed * 5.0 + ai) * 0.16;
            targetArmR = 0.52 + Math.cos(elapsed * 5.0 + ai) * 0.16;
            targetHeadPitch = 0.18;
          } else if (a.def.role === 'barber') {
            // Stropping razor / adjusting barber towel
            targetArmR = 0.64 + Math.sin(elapsed * 4.6 + ai) * 0.2;
            targetArmL = 0.44 - Math.sin(elapsed * 4.6 + ai) * 0.14;
            targetHeadPitch = 0.08;
          } else if (a.def.role === 'innkeeper') {
            // Checking guest ledger at reception desk
            targetArmR = 0.42 + Math.sin(elapsed * 2.6 + ai) * 0.1;
            targetArmL = 0.34;
            targetHeadPitch = 0.16;
          }
        }
        a.leftArm.rotation.x += (targetArmL - a.leftArm.rotation.x) * Math.min(1, safeDt * 4.5);
        a.rightArm.rotation.x += (targetArmR - a.rightArm.rotation.x) * Math.min(1, safeDt * 4.5);
        a.headPitch += (targetHeadPitch - a.headPitch) * Math.min(1, safeDt * 4.5);

        let targetHeadYaw = Math.sin(elapsed * 0.55 + ai * 2.4) * 0.22;
        if (distP < 9.5 && distP > 0.2) {
          const rel = wrapAngleDelta(Math.atan2(-dxP, -dzP), a.heading);
          if (Math.abs(rel) < 1.35) targetHeadYaw = THREE.MathUtils.clamp(rel, -0.72, 0.72);
        }
        a.headYaw += (targetHeadYaw - a.headYaw) * Math.min(1, safeDt * 5.0);
        a.head.rotation.y = a.headYaw;
        a.head.rotation.x = a.headPitch;
      }

      a.group.position.set(a.position.x, a.position.y, a.position.z);
      a.group.rotation.set(0, a.heading, 0);
    }

    // 2. RAGE-Style 3-Tier Virtual NPC Simulation (Zero-Allocation Hot Loop!)
    // - Tier 0 (<= 95m): Full 60Hz articulated animation, conversations, head-tracking & sidestepping
    // - Tier 1 (95..260m): Staggered ~20Hz simplified walking (skips conversation scans & fine head/shoulder gestures)
    // - Tier 2 (> 260m): Lightweight ~2Hz Virtual Schedule Mode (advances patrol timers/positions with ZERO InstancedMesh matrix writes!)
    const totalCrowdCount = this.crowd.length;
    let anyMatrixUpdated = false;
    for (let i = 0; i < totalCrowdCount; i++) {
      const c = this.crowd[i];
      const dSqPlayer = (playerPos.x - c.x) * (playerPos.x - c.x) + (playerPos.z - c.z) * (playerPos.z - c.z);
      let effDt = safeDt;
      let simTier: 0 | 1 | 2 = 0;
      if (frameTick > 1) {
        if (dSqPlayer > 260 * 260) {
          simTier = 2;
          c.wasVirtual = true;
          if ((frameTick + i) % 30 !== 0) continue;
          effDt = Math.min(0.55, safeDt * 30);
          // Lightweight Virtual Schedule Mode (~2Hz): advance patrol/timer state cleanly with ZERO InstancedMesh matrix writes!
          if (!c.alive || c.state === 'station_aboard') continue;
          c.stateTimer -= effDt;
          if (c.state === 'flee') {
            if (c.stateTimer <= 0) {
              if (c.stationZoneIdx >= 0) this.chooseStationActivity(c, dayTimeHours, weather);
              else this.chooseNextActivity(c, i, dayTimeHours, weather, true);
            }
          } else if (c.stationZoneIdx >= 0) {
            if (c.stateTimer <= 0) {
              this.chooseStationActivity(c, dayTimeHours, weather);
            } else if (c.state === 'station_stroll') {
              const sdx = c.tx - c.x;
              const sdz = c.tz - c.z;
              const sd = Math.hypot(sdx, sdz);
              if (sd > 0.6) {
                const step = Math.min(sd, c.baseSpeed * effDt);
                c.x += (sdx / sd) * step;
                c.z += (sdz / sd) * step;
                const zRef = this.stationZones[c.stationZoneIdx];
                if (zRef) {
                  this.clampToStationPlatform(zRef, c.platformSide, c.x, c.z, this.tmpPos);
                  c.x = this.tmpPos.x;
                  c.z = this.tmpPos.z;
                  c.y = zRef.deckY;
                }
                c.heading = Math.atan2(-sdx, -sdz);
              }
            }
          } else {
            if (c.state === 'patrol' || c.state === 'stroll') {
              const vdx = c.tx - c.x;
              const vdz = c.tz - c.z;
              const vd = Math.hypot(vdx, vdz);
              if (vd > 0.8) {
                const step = Math.min(vd, c.baseSpeed * effDt);
                const nx = c.x + (vdx / vd) * step;
                const nz = c.z + (vdz / vd) * step;
                if (!this.isOnRailTrack(nx, nz)) {
                  c.x = nx;
                  c.z = nz;
                  c.y = groundHeightAt(c.x, c.z, c.y + 0.55) + c.indoorBoost;
                }
                c.heading = Math.atan2(-vdx, -vdz);
              } else if (c.state === 'patrol' && c.patrolLoopIdx >= 0 && c.stateTimer > 0) {
                const town = this.districts[c.townIndex];
                const loop = town && town.patrolLoops[c.patrolLoopIdx];
                if (loop && loop.length > 0) {
                  c.patrolWpIdx = (c.patrolWpIdx + (c.patrolDir === 1 ? 1 : loop.length - 1)) % loop.length;
                  c.tx = loop[c.patrolWpIdx][0];
                  c.tz = loop[c.patrolWpIdx][1];
                }
              } else {
                this.chooseNextActivity(c, i, dayTimeHours, weather, true);
              }
            } else if (c.stateTimer <= 0) {
              this.chooseNextActivity(c, i, dayTimeHours, weather, true);
            }
          }
          continue;
        } else if (dSqPlayer > 95 * 95) {
          simTier = 1;
          if (!c.wasVirtual && (frameTick + i) % 3 !== 0) continue;
          effDt = c.wasVirtual ? safeDt : Math.min(0.12, safeDt * 3);
        }
      }
      c.wasVirtual = false;
      const isMidTier = simTier === 1;
      anyMatrixUpdated = true;
      if (c.twitchTimer > 0) c.twitchTimer = Math.max(0, c.twitchTimer - effDt);
      if (c.interactTimer > 0) c.interactTimer = Math.max(0, c.interactTimer - effDt);

      // DEAD FALLEN CORPSE POSE (stays on ground & twitches when shot!)
      if (!c.alive) {
        if (c.fallProgress < 1) {
          c.fallProgress = Math.min(1, c.fallProgress + effDt * 3.2);
        }
        const slot = i;
        const f = c.fallProgress;
        const twitch = c.twitchTimer > 0 ? Math.sin(c.twitchTimer * 70) * 0.08 : 0;
        const fx = -Math.sin(c.fallYaw);
        const fz = -Math.cos(c.fallYaw);
        const rx = Math.cos(c.fallYaw);
        const rz = -Math.sin(c.fallYaw);
        const baseY = c.y + 0.16;

        this.dummy.position.set(
          c.x + fx * 0.92 * f,
          THREE.MathUtils.lerp(c.y + 1.18, baseY + 0.04, f) + Math.abs(twitch),
          c.z + fz * 0.92 * f
        );
        this.dummy.rotation.set(-f * (Math.PI * 0.48) + twitch, c.fallYaw, twitch);
        this.dummy.scale.set(1.06, 1, 0.76);
        this.dummy.updateMatrix();
        this.crowdTorsoInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(
          c.x + fx * 0.68 * f,
          THREE.MathUtils.lerp(c.y + 0.9, baseY + 0.02, f),
          c.z + fz * 0.68 * f
        );
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.crowdPelvisInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(
          c.x + fx * 1.44 * f,
          THREE.MathUtils.lerp(c.y + 1.68, baseY, f),
          c.z + fz * 1.44 * f
        );
        this.dummy.rotation.set(-f * (Math.PI * 0.46), c.fallYaw + 0.25, 0);
        this.dummy.scale.set(0.9, 1.04, 0.95);
        this.dummy.updateMatrix();
        this.crowdHeadInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(
          c.x + fx * 1.78 * f + rx * 0.28 * f,
          THREE.MathUtils.lerp(c.y + 1.78, c.y + 0.04, f),
          c.z + fz * 1.78 * f + rz * 0.28 * f
        );
        this.dummy.rotation.set(0.18 * f, c.fallYaw + 1.1, 0.22 * f);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.crowdHatInst.setMatrixAt(slot, this.dummy.matrix);

        const hipLy = THREE.MathUtils.lerp(c.y + 0.9, baseY, f);
        this.dummy.position.set(c.x - rx * 0.12 + fx * 0.64 * f, hipLy, c.z - rz * 0.12 + fz * 0.64 * f);
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw + 0.14, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.crowdThighLInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(c.x - rx * 0.17 + fx * 0.22 * f, THREE.MathUtils.lerp(c.y + 0.46, baseY, f), c.z - rz * 0.17 + fz * 0.22 * f);
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw + 0.22, 0);
        this.dummy.updateMatrix();
        this.crowdShinLInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(c.x + rx * 0.12 + fx * 0.64 * f, hipLy, c.z + rz * 0.12 + fz * 0.64 * f);
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw - 0.18, 0);
        this.dummy.updateMatrix();
        this.crowdThighRInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(c.x + rx * 0.18 + fx * 0.22 * f, THREE.MathUtils.lerp(c.y + 0.46, baseY, f), c.z + rz * 0.18 + fz * 0.22 * f);
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw - 0.26, 0);
        this.dummy.updateMatrix();
        this.crowdShinRInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(c.x - rx * 0.34 + fx * 0.95 * f, THREE.MathUtils.lerp(c.y + 1.18, baseY, f), c.z - rz * 0.34 + fz * 0.95 * f);
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw + 0.65, 0.4 * f);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.crowdArmLInst.setMatrixAt(slot, this.dummy.matrix);

        this.dummy.position.set(c.x + rx * 0.34 + fx * 0.95 * f, THREE.MathUtils.lerp(c.y + 1.18, baseY, f), c.z + rz * 0.34 + fz * 0.95 * f);
        this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw - 0.65, -0.4 * f);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.crowdArmRInst.setMatrixAt(slot, this.dummy.matrix);
        continue;
      }

      const distPlayer = dSqPlayer < 81 ? Math.sqrt(dSqPlayer) : 99;
      let stride = 0;
      let armLRot = 0;
      let armRRot = 0;
      let headNod = 0;
      let isSitting = false;
      let targetHeadYaw = 0;

      // RAIL STATION PASSENGER BEHAVIOR (Platform-Only Boarding, Bench Sitting, Canopy Shelter & True Station-to-Station Travel!)
      if (c.stationZoneIdx >= 0 && c.state !== 'flee') {
        const zone = this.stationZones[c.stationZoneIdx];

        if (c.state === 'station_aboard') {
          c.stateTimer -= effDt;
          const destZone = this.stationZones[c.destStationZoneIdx] ?? zone;
          let matchedDoor: StoppedTrainDoorSpot | null = null;
          if (stoppedDoors.length > 0 && destZone && c.stateTimer <= 0) {
            let matchCount = 0;
            for (let di = 0; di < stoppedDoors.length; di++) {
              const dSpot = stoppedDoors[di];
              if (
                dSpot.stationName === destZone.stationName &&
                (c.boardTrainId === null || dSpot.trainId === c.boardTrainId)
              ) {
                if (matchCount === 0 || (i % (matchCount + 1)) === 0) {
                  matchedDoor = dSpot;
                }
                matchCount++;
              }
            }
          }
          if (matchedDoor && destZone) {
            c.stationZoneIdx = c.destStationZoneIdx;
            c.townName = destZone.stationName;
            c.platformSide = matchedDoor.side;
            c.x = matchedDoor.doorX;
            c.z = matchedDoor.doorZ;
            c.y = destZone.deckY;
            c.boardTrainId = null;
            c.stationFleeOffRamp = false;
            this.chooseStationActivity(c, dayTimeHours, weather);
          } else {
            this.hideCrowdSlot(i);
            continue;
          }
        } else {
          // Zero-allocation scan for stopped train doors on THIS passenger's EXACT platform side (NEVER cross railway tracks!)
          let closestDoor: StoppedTrainDoorSpot | null = null;
          let closestDoorDist = Infinity;
          if (stoppedDoors.length > 0 && zone) {
            for (let di = 0; di < stoppedDoors.length; di++) {
              const dSpot = stoppedDoors[di];
              if (dSpot.stationName === zone.stationName && dSpot.side === c.platformSide) {
                const dd = Math.hypot(dSpot.doorX - c.x, dSpot.doorZ - c.z);
                if (dd < closestDoorDist) {
                  closestDoorDist = dd;
                  closestDoor = dSpot;
                }
              }
            }
          }

          if (this.activeNpcId === c.id || c.interactTimer > 0) {
            const lookH = Math.atan2(-(playerPos.x - c.x), -(playerPos.z - c.z));
            c.heading = turnHeadingToward(c.heading, lookH, 7.0, effDt);
            c.gesturePhase += effDt * 4.5;
            armRRot = 0.55 + Math.sin(c.gesturePhase) * 0.28;
            armLRot = 0.25 + Math.cos(c.gesturePhase * 0.8) * 0.16;
            headNod = Math.sin(c.gesturePhase * 0.9) * 0.1;
            isSitting = c.state === 'station_sit' && Math.hypot(c.tx - c.x, c.tz - c.z) <= 0.45;
          } else if (c.state === 'station_board') {
            if (!closestDoor) {
              this.chooseStationActivity(c, dayTimeHours, weather);
            } else {
              const dx = c.tx - c.x;
              const dz = c.tz - c.z;
              const d = Math.hypot(dx, dz);
              if (d < 1.35) {
                const numZones = Math.max(1, this.stationZones.length);
                c.state = 'station_aboard';
                c.boardTrainId = closestDoor.trainId;
                c.destStationZoneIdx =
                  numZones > 1
                    ? (c.stationZoneIdx + 1 + ((i + Math.floor(elapsed)) % (numZones - 1))) % numZones
                    : c.stationZoneIdx;
                c.stateTimer = 8;
                this.hideCrowdSlot(i);
                continue;
              } else {
                const boardSpd = c.baseSpeed * (isStorm ? 1.42 : 1.28);
                let nx = c.x + (dx / d) * boardSpd * effDt;
                let nz = c.z + (dz / d) * boardSpd * effDt;
                if (zone) {
                  this.clampToStationPlatform(zone, c.platformSide, nx, nz, this.tmpPos);
                  nx = this.tmpPos.x;
                  nz = this.tmpPos.z;
                }
                c.x = nx;
                c.z = nz;
                c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
                c.heading = turnHeadingToward(c.heading, Math.atan2(-dx, -dz), 8.5, effDt);
                c.walkPhase += effDt * (4.2 + boardSpd * 1.35);
                stride = Math.sin(c.walkPhase) * 0.46;
                armLRot = -stride * 0.72;
                armRRot = stride * 0.72;
              }
            }
          } else if (c.stationFleeOffRamp && zone) {
            // Calmly walk back to the station via the nearest open platform end ramp after fleeing gunfire!
            const zdx = c.x - zone.cx;
            const zdz = c.z - zone.cz;
            const cLx = zdx * zone.cosR - zdz * zone.sinR;
            const cLz = zdx * zone.sinR + zdz * zone.cosR;
            const sideLx = c.platformSide * cLx;
            const onDeck =
              Math.abs(cLz) <= zone.halfLen - 2.0 &&
              sideLx >= zone.platCenterX - zone.platHalfW + 0.6 &&
              sideLx <= zone.platCenterX + zone.platHalfW - 0.5;
            if (onDeck) {
              c.stationFleeOffRamp = false;
              c.stuckTimer = 0;
            } else {
              const rampSign = cLz >= 0 ? 1 : -1;
              // First walk cleanly around any station wall to the rail-safe ramp foot, then straight up the open ramp!
              const onRampZone =
                Math.abs(cLz) >= zone.halfLen - 1.5 &&
                Math.abs(cLz) <= zone.halfLen + 8.5 &&
                sideLx >= zone.platCenterX - zone.platHalfW + 0.6 &&
                sideLx <= zone.platCenterX + zone.platHalfW + 0.4;
              const besideWall = Math.abs(cLz) < zone.halfLen + 4.5 && sideLx > zone.platCenterX + zone.platHalfW - 0.2;
              const targetLx = onRampZone
                ? c.platformSide * (zone.platCenterX - 1.6)
                : besideWall
                ? c.platformSide * (zone.platCenterX + zone.platHalfW + 1.8)
                : c.platformSide * (zone.platCenterX + 0.6);
              const targetLz = onRampZone
                ? rampSign * (zone.halfLen - 3.5)
                : besideWall
                ? rampSign * (zone.halfLen + 7.8)
                : rampSign * (zone.halfLen + 7.2);
              const wxT = zone.cx + targetLx * zone.cosR + targetLz * zone.sinR;
              const wzT = zone.cz - targetLx * zone.sinR + targetLz * zone.cosR;
              const rdx = wxT - c.x;
              const rdz = wzT - c.z;
              const rd = Math.hypot(rdx, rdz) || 1;
              let dirX = rdx / rd;
              let dirZ = rdz / rd;
              const moveSpd = c.baseSpeed * (isStorm ? 1.32 : 1.08);
              const nx = c.x + dirX * moveSpd * effDt;
              const nz = c.z + dirZ * moveSpd * effDt;
              let rx = nx;
              let rz = nz;
              if (colliders) {
                const res = colliders.resolve(nx, nz, 0.38, c.y);
                rx = res.x;
                rz = res.z;
              }
              const onRamp = this.isOnStationRampSafe(zone, c.platformSide, rx, rz);
              const onRails = onRamp ? false : this.isOnRailTrack(rx, rz);
              const deepWater = waterDepthAt(rx, rz, c.y) > 0.72;
              if (!onRails && !deepWater) {
                c.x = rx;
                c.z = rz;
                c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
              } else {
                // Step outward away from tracks if grazing the rail guard while returning
                const ox = c.platformSide * zone.cosR;
                const oz = -c.platformSide * zone.sinR;
                c.x += ox * moveSpd * effDt;
                c.z += oz * moveSpd * effDt;
                c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
              }
              c.heading = turnHeadingToward(c.heading, Math.atan2(-dirX, -dirZ), 7.5, effDt);
              c.walkPhase += effDt * (3.6 + moveSpd * 1.35);
              stride = Math.sin(c.walkPhase) * 0.38;
              armLRot = -stride * 0.65;
              armRRot = stride * 0.65;
            }
          } else {
            if (closestDoor && ((i + Math.floor(elapsed * 0.08)) % 5 < 3)) {
              if (c.benchIdx >= 0) {
                this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
                c.benchSeat = null;
                c.benchIdx = -1;
              }
              c.state = 'station_board';
              c.tx = closestDoor.doorX;
              c.tz = closestDoor.doorZ;
              c.stateTimer = 14;
            } else {
              c.stateTimer -= effDt;
              const dx = c.tx - c.x;
              const dz = c.tz - c.z;
              const d = Math.hypot(dx, dz);
              if (d > 0.45) {
                let dirX = dx / d;
                let dirZ = dz / d;
                // Polite sidestep around Silas on the platform while staying clamped away from tracks!
                if (distPlayer < 2.2 && distPlayer > 0.1) {
                  const awayX = (c.x - playerPos.x) / distPlayer;
                  const awayZ = (c.z - playerPos.z) / distPlayer;
                  const sideSign = (i % 2 === 0 ? 1 : -1);
                  const avoidW = (2.2 - distPlayer) / 2.2;
                  dirX += (awayX * 0.65 - awayZ * sideSign * 0.75) * avoidW;
                  dirZ += (awayZ * 0.65 + awayX * sideSign * 0.75) * avoidW;
                  const dl = Math.hypot(dirX, dirZ) || 1;
                  dirX /= dl;
                  dirZ /= dl;
                }
                const moveSpd = c.baseSpeed * (isStorm ? 1.34 : isNight ? 0.85 : 1.0);
                let nx = c.x + dirX * moveSpd * effDt;
                let nz = c.z + dirZ * moveSpd * effDt;
                if (zone) {
                  this.clampToStationPlatform(zone, c.platformSide, nx, nz, this.tmpPos);
                  nx = this.tmpPos.x;
                  nz = this.tmpPos.z;
                }
                c.x = nx;
                c.z = nz;
                c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
                c.heading = turnHeadingToward(c.heading, Math.atan2(-dirX, -dirZ), 7.5, effDt);
                c.walkPhase += effDt * (3.6 + moveSpd * 1.35);
                stride = Math.sin(c.walkPhase) * 0.38;
                armLRot = -stride * 0.65;
                armRRot = stride * 0.65;
                if (isStorm) headNod = 0.14;
              } else if (c.state === 'station_sit' && c.benchSeat) {
                c.x = c.benchSeat.x;
                c.z = c.benchSeat.z;
                c.y = c.benchSeat.y;
                c.heading = turnHeadingToward(c.heading, c.benchSeat.heading, 6.0, effDt);
                isSitting = true;
                c.gesturePhase += effDt * 2.1;
                armLRot = 0.56 + Math.sin(c.gesturePhase + i) * 0.08;
                armRRot = 0.62 + Math.cos(c.gesturePhase * 0.9 + i) * 0.12;
                headNod = Math.sin(c.gesturePhase * 0.7 + i) * 0.07;
                if (c.stateTimer <= 0) this.chooseStationActivity(c, dayTimeHours, weather);
              } else {
                // Standing & waiting on platform facing the tracks
                c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
                if (zone) {
                  const faceX = -c.platformSide * zone.cosR;
                  const faceZ = c.platformSide * zone.sinR;
                  const desiredH = Math.atan2(-faceX, -faceZ) + Math.sin(elapsed * 0.35 + i) * 0.24;
                  c.heading = turnHeadingToward(c.heading, desiredH, 3.5, effDt);
                }
                c.gesturePhase += effDt * 2.4;
                armRRot = isStorm ? 0.38 : 0.24 + Math.sin(c.gesturePhase + i) * 0.14;
                armLRot = isStorm ? 0.34 : 0.12 + Math.cos(c.gesturePhase + i) * 0.08;
                headNod = Math.sin(c.gesturePhase * 0.8 + i) * 0.06 + (isStorm ? 0.1 : 0);
                if (c.stateTimer <= 0) this.chooseStationActivity(c, dayTimeHours, weather);
              }
            }
          }
        }
      } else if (c.state === 'flee') {
        // PANICKED SPRINT AWAY FROM GUNFIRE — strictly grounded, rail-safe, ramp-exiting & smooth wall-sliding!
        c.stateTimer -= effDt;
        const runSpd = (4.1 + (i % 5) * 0.24) * (c.personality === 'nervous' ? 1.22 : c.personality === 'gruff' ? 0.92 : 1.0);
        if (c.stationZoneIdx >= 0) {
          const zRef = this.stationZones[c.stationZoneIdx];
          if (zRef) {
            const zdx = c.x - zRef.cx;
            const zdz = c.z - zRef.cz;
            const cLx = zdx * zRef.cosR - zdz * zRef.sinR;
            const cLz = zdx * zRef.sinR + zdz * zRef.cosR;
            const shotLz = (c.fleeShotX - zRef.cx) * zRef.sinR + (c.fleeShotZ - zRef.cz) * zRef.cosR;

            if (!c.stationFleeOffRamp) {
              // Approaching within 4.5m of platform end: run down the open exit ramp if clear, or reverse cleanly if shot blocks that end!
              const nearEnd =
                (c.stationFleeSign > 0 && cLz >= zRef.halfLen - 4.5) ||
                (c.stationFleeSign < 0 && cLz <= -(zRef.halfLen - 4.5));
              if (nearEnd) {
                const endTargetLz = c.stationFleeSign * (zRef.halfLen + 3.0);
                if (Math.abs(shotLz - endTargetLz) < 14.0) {
                  // Shot is blocking this exit end — duck/turn smoothly back toward the opposite sheltered end!
                  c.stationFleeSign = c.stationFleeSign > 0 ? -1 : 1;
                  c.stuckTimer = 0;
                } else {
                  // Exit ramp is clear — release from platform clamping and sprint smoothly down the ramp onto open ground!
                  c.stationFleeOffRamp = true;
                  c.stuckTimer = 0;
                  const outX = c.platformSide * zRef.cosR;
                  const outZ = -c.platformSide * zRef.sinR;
                  const fx = zRef.sinR * c.stationFleeSign * 0.92 + outX * 0.38;
                  const fz = zRef.cosR * c.stationFleeSign * 0.92 + outZ * 0.38;
                  const fLen = Math.hypot(fx, fz) || 1;
                  c.fleeDirX = fx / fLen;
                  c.fleeDirZ = fz / fLen;
                }
              }
            }

            if (!c.stationFleeOffRamp) {
              // Sprint lengthwise along the clear obstacle-free platform promenade (platCenterX - 1.75) away from the shot!
              const safeCenterLx = c.platformSide * (zRef.platCenterX - 1.75);
              const latPull = THREE.MathUtils.clamp((safeCenterLx - cLx) * 0.65, -0.68, 0.68);
              let fx = zRef.sinR * c.stationFleeSign + zRef.cosR * latPull;
              let fz = zRef.cosR * c.stationFleeSign - zRef.sinR * latPull;
              const fLen = Math.hypot(fx, fz) || 1;
              c.fleeDirX = fx / fLen;
              c.fleeDirZ = fz / fLen;

              const nx = c.x + c.fleeDirX * runSpd * effDt;
              const nz = c.z + c.fleeDirZ * runSpd * effDt;
              let rx = nx;
              let rz = nz;
              let rHit = false;
              if (colliders) {
                const res = colliders.resolve(nx, nz, 0.42, c.y);
                rx = res.x;
                rz = res.z;
                rHit = res.hit;
              }
              // Keep lateral position strictly inside platform width so NPCs never fall onto live tracks or outer edge,
              // while letting localZ advance freely toward the open end ramps!
              const rdx = rx - zRef.cx;
              const rdz = rz - zRef.cz;
              let rLx = rdx * zRef.cosR - rdz * zRef.sinR;
              let rLz = rdx * zRef.sinR + rdz * zRef.cosR;
              const minSide = zRef.platCenterX - zRef.platHalfW + 0.72;
              const maxSide = zRef.platCenterX + zRef.platHalfW - 0.72;
              rLx = c.platformSide * THREE.MathUtils.clamp(c.platformSide * rLx, minSide, maxSide);
              const maxPlatLz = zRef.halfLen + 1.5;
              if (rLz < -maxPlatLz) rLz = -maxPlatLz;
              else if (rLz > maxPlatLz) rLz = maxPlatLz;
              rx = zRef.cx + rLx * zRef.cosR + rLz * zRef.sinR;
              rz = zRef.cz - rLx * zRef.sinR + rLz * zRef.cosR;

              const moved = Math.hypot(rx - c.x, rz - c.z);
              if (rHit && moved < runSpd * effDt * 0.3) {
                c.stuckTimer += effDt;
                // Steer directly toward the clear promenade centerline to slip around any bench, pillar, or crate!
                const nudgeLx = rLx + THREE.MathUtils.clamp(safeCenterLx - rLx, -0.5, 0.5) * Math.min(1, effDt * 8);
                rx = zRef.cx + nudgeLx * zRef.cosR + rLz * zRef.sinR;
                rz = zRef.cz - nudgeLx * zRef.sinR + rLz * zRef.cosR;
                if (c.stuckTimer > 0.45) {
                  c.stationFleeSign = c.stationFleeSign > 0 ? -1 : 1;
                  c.stuckTimer = 0;
                }
              } else {
                c.stuckTimer = Math.max(0, c.stuckTimer - effDt * 2.0);
              }
              c.x = rx;
              c.z = rz;
              c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
            } else {
              // Running down the open station exit ramp & fleeing safely across open ground away from the tracks!
              const sideLx = c.platformSide * cLx;
              const onExitRamp = Math.abs(cLz) <= zRef.halfLen + 8.5 && sideLx <= zRef.platCenterX + zRef.platHalfW + 0.6;
              if (onExitRamp) {
                // Guide smoothly down the ramp while gently clearing outward past the rail guard corridor
                const targetLx = c.platformSide * (zRef.platCenterX + 0.8);
                const latPull = THREE.MathUtils.clamp((targetLx - cLx) * 0.4, -0.52, 0.52);
                const fx = zRef.sinR * c.stationFleeSign + zRef.cosR * latPull;
                const fz = zRef.cosR * c.stationFleeSign - zRef.sinR * latPull;
                const fLen = Math.hypot(fx, fz) || 1;
                c.fleeDirX = fx / fLen;
                c.fleeDirZ = fz / fLen;
              } else if (sideLx < zRef.platCenterX + 2.5 && Math.abs(cLz) < zRef.halfLen + 28) {
                // Past the ramp foot: gently steer outward away from the railway corridor onto open frontier ground
                const outX = c.platformSide * zRef.cosR;
                const outZ = -c.platformSide * zRef.sinR;
                const fx = c.fleeDirX + outX * 0.45 * effDt * 4;
                const fz = c.fleeDirZ + outZ * 0.45 * effDt * 4;
                const fLen = Math.hypot(fx, fz) || 1;
                c.fleeDirX = fx / fLen;
                c.fleeDirZ = fz / fLen;
              }

              const nx = c.x + c.fleeDirX * runSpd * effDt;
              const nz = c.z + c.fleeDirZ * runSpd * effDt;
              let rx = nx;
              let rz = nz;
              let rHit = false;
              if (colliders) {
                const res = colliders.resolve(nx, nz, 0.42, c.y);
                rx = res.x;
                rz = res.z;
                rHit = res.hit;
              }
              const onRampSafe = this.isOnStationRampSafe(zRef, c.platformSide, rx, rz);
              const rdx = rx - zRef.cx;
              const rdz = rz - zRef.cz;
              const rLx = rdx * zRef.cosR - rdz * zRef.sinR;
              const rLz = rdx * zRef.sinR + rdz * zRef.cosR;
              const insideLiveTracks = Math.abs(rLz) <= zRef.halfLen + 12 && c.platformSide * rLx < zRef.platCenterX - zRef.platHalfW + 0.55;
              const onRails = insideLiveTracks || (!onRampSafe && this.isOnRailTrack(rx, rz));
              const deepWater = waterDepthAt(rx, rz, c.y) > 0.75;
              const candY = groundHeightAt(rx, rz, c.y + 0.55);
              const steepJump = !onRampSafe && Math.abs(candY - c.y) > 1.35;
              const moved = Math.hypot(rx - c.x, rz - c.z);
              if (rHit || deepWater || onRails || steepJump) {
                const blockedHard = deepWater || onRails || steepJump || moved < runSpd * effDt * 0.22;
                this.slideFleeDirection(
                  c.fleeDirX,
                  c.fleeDirZ,
                  nx,
                  nz,
                  rx,
                  rz,
                  i % 2 === 0 ? 1 : -1,
                  blockedHard,
                  this.tmpSlide
                );
                c.fleeDirX = this.tmpSlide.x;
                c.fleeDirZ = this.tmpSlide.z;
              }
              if (!deepWater && !onRails && !steepJump) {
                c.x = rx;
                c.z = rz;
                c.y = candY;
              } else {
                c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
              }
            }
          }
        } else {
          const nx = c.x + c.fleeDirX * runSpd * effDt;
          const nz = c.z + c.fleeDirZ * runSpd * effDt;
          let rx = nx;
          let rz = nz;
          let rHit = false;
          if (colliders) {
            const res = colliders.resolve(nx, nz, 0.42, c.y);
            rx = res.x;
            rz = res.z;
            rHit = res.hit;
          }
          const deepWater = waterDepthAt(rx, rz, c.y) > 0.75;
          const onRails = this.isOnRailTrack(rx, rz);
          const candY = groundHeightAt(rx, rz, c.y + 0.55);
          const steepJump = Math.abs(candY - c.y) > 1.25;
          const moved = Math.hypot(rx - c.x, rz - c.z);
          if (rHit || deepWater || onRails || steepJump) {
            const stalled = moved < runSpd * effDt * 0.22;
            if (stalled) c.stuckTimer += effDt;
            const blockedHard = deepWater || onRails || steepJump || c.stuckTimer > 0.35;
            if (c.stuckTimer > 0.35) c.stuckTimer = 0;
            this.slideFleeDirection(
              c.fleeDirX,
              c.fleeDirZ,
              nx,
              nz,
              rx,
              rz,
              i % 2 === 0 ? 1 : -1,
              blockedHard,
              this.tmpSlide
            );
            c.fleeDirX = this.tmpSlide.x;
            c.fleeDirZ = this.tmpSlide.z;
          } else {
            c.stuckTimer = Math.max(0, c.stuckTimer - effDt * 2.0);
          }
          if (!deepWater && !onRails && !steepJump) {
            c.x = rx;
            c.z = rz;
            c.y = candY;
          } else {
            c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
          }
        }
        c.heading = turnHeadingToward(c.heading, Math.atan2(-c.fleeDirX, -c.fleeDirZ), 10.0, effDt);
        c.walkPhase += effDt * 12.2;
        stride = Math.sin(c.walkPhase) * 0.82;
        armLRot = 1.75 + Math.sin(c.walkPhase) * 0.65;
        armRRot = 1.75 - Math.sin(c.walkPhase) * 0.65;
        if (c.stateTimer <= 0) {
          c.stuckTimer = 0;
          if (c.stationZoneIdx >= 0) {
            this.chooseStationActivity(c, dayTimeHours, weather);
          } else {
            this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
          }
        }
      } else if (this.activeNpcId === c.id || c.interactTimer > 0) {
        const lookH = Math.atan2(-(playerPos.x - c.x), -(playerPos.z - c.z));
        c.heading = turnHeadingToward(c.heading, lookH, 7.5, effDt);
        c.gesturePhase += effDt * 4.5;
        armRRot = 0.55 + Math.sin(c.gesturePhase) * 0.28;
        armLRot = 0.25 + Math.cos(c.gesturePhase * 0.8) * 0.16;
        headNod = Math.sin(c.gesturePhase * 0.9) * 0.1;
      } else {
        // TOWN CITIZEN AI (Multi-point Patrols, Daily Routines, Weather Sheltering, Conversations, Venues, Wagon & Player Avoidance!)
        c.stateTimer -= effDt;
        const dx = c.tx - c.x;
        const dz = c.tz - c.z;
        const d = Math.hypot(dx, dz);
        const insidePass = c.state === 'visit_venue' && c.venueStage >= 1;

        if (c.pauseTimer > 0) {
          // Natural pause at a patrol waypoint or street corner to look around
          c.pauseTimer -= effDt;
          c.gesturePhase += effDt * 2.0;
          targetHeadYaw = Math.sin(c.gesturePhase * 0.7 + i) * 0.34;
          armRRot = 0.08 + Math.sin(c.gesturePhase * 0.6 + i) * 0.06;
          armLRot = 0.06;
          if (isStorm) {
            c.pauseTimer = 0;
          } else if (c.pauseTimer <= 0) {
            if (c.state === 'patrol' && c.patrolLoopIdx >= 0) {
              const town = this.districts[c.townIndex];
              const loop = town && town.patrolLoops[c.patrolLoopIdx];
              if (loop && loop.length > 0 && c.stateTimer > 0) {
                c.patrolWpIdx = (c.patrolWpIdx + (c.patrolDir === 1 ? 1 : loop.length - 1)) % loop.length;
                c.tx = loop[c.patrolWpIdx][0] + (Math.random() - 0.5) * 1.4;
                c.tz = loop[c.patrolWpIdx][1] + (Math.random() - 0.5) * 1.4;
              } else {
                this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
              }
            } else {
              this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
            }
          }
        } else if (d > 0.75) {
          // Compute adaptive speed based on weather & time of day
          let moveSpd = c.baseSpeed;
          if (isStorm && !insidePass) {
            moveSpd *= 1.38; // Hurry toward covered porches or saloons in rain/dust!
          } else if (isNight) {
            moveSpd *= 0.8;
          } else if (isMorning) {
            moveSpd *= 1.08;
          }

          let dirX = dx / d;
          let dirZ = dz / d;

          // Polite sidestep around Silas when walking outdoors
          if (!insidePass && distPlayer < 2.35 && distPlayer > 0.1) {
            const awayX = (c.x - playerPos.x) / distPlayer;
            const awayZ = (c.z - playerPos.z) / distPlayer;
            const sideSign = i % 2 === 0 ? 1 : -1;
            const avoidW = (2.35 - distPlayer) / 2.35;
            dirX += (awayX * 0.65 - awayZ * sideSign * 0.85) * avoidW;
            dirZ += (awayZ * 0.65 + awayX * sideSign * 0.85) * avoidW;
          }

          // Yield & step aside from oncoming horse-drawn wagons!
          if (!insidePass && wagonCount > 0) {
            for (let wi = 0; wi < wagonCount; wi++) {
              const w = wagonPositions![wi];
              const wdx = c.x - w.x;
              const wdz = c.z - w.z;
              const wDistSq = wdx * wdx + wdz * wdz;
              if (wDistSq < 5.4 * 5.4 && wDistSq > 0.01) {
                const wDist = Math.sqrt(wDistSq);
                const push = (5.4 - wDist) / 5.4;
                dirX += (wdx / wDist) * push * 1.85;
                dirZ += (wdz / wDist) * push * 1.85;
                if (wDist < 3.8) moveSpd = Math.max(moveSpd, c.baseSpeed * 1.32);
              }
            }
          }

          const dirLen = Math.hypot(dirX, dirZ) || 1;
          dirX /= dirLen;
          dirZ /= dirLen;

          const nx = c.x + dirX * moveSpd * effDt;
          const nz = c.z + dirZ * moveSpd * effDt;
          let rx = nx;
          let rz = nz;
          let rHit = false;
          if (colliders && !insidePass) {
            const res = colliders.resolve(nx, nz, 0.38, c.y);
            rx = res.x;
            rz = res.z;
            rHit = res.hit;
          }
          const deepWater = !insidePass && waterDepthAt(rx, rz, c.y) > 0.72;
          const onRails = !insidePass && this.isOnRailTrack(rx, rz);
          const candY = groundHeightAt(rx, rz, c.y + 0.55) + c.indoorBoost;
          const steepJump = !insidePass && Math.abs(candY - c.y) > 1.25;

          if (!deepWater && !onRails && !steepJump) {
            c.x = rx;
            c.z = rz;
            c.y = candY;
            c.stuckTimer = rHit ? c.stuckTimer + effDt : Math.max(0, c.stuckTimer - effDt * 2.0);
          } else {
            c.stuckTimer += effDt * 1.8;
            c.y = groundHeightAt(c.x, c.z, c.y + 0.55) + c.indoorBoost;
          }

          c.heading = turnHeadingToward(c.heading, Math.atan2(-dirX, -dirZ), 7.2, effDt);
          c.walkPhase += effDt * (3.6 + moveSpd * 1.35);
          stride = Math.sin(c.walkPhase) * (isStorm && !insidePass ? 0.48 : 0.38);
          armLRot = isStorm && !insidePass ? 0.38 - stride * 0.45 : -stride * 0.65;
          armRRot = isStorm && !insidePass ? 0.38 + stride * 0.45 : stride * 0.65;
          if (isStorm && !insidePass) headNod = 0.14;

          if ((c.stuckTimer > 1.75 || (rHit && c.stateTimer < 9)) && !insidePass) {
            this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
          }
        } else {
          // Reached target position — execute lively frontier behavior!
          if (c.state === 'visit_venue' && c.activeVenue) {
            if (c.venueStage === 0) {
              c.venueStage = 1;
              c.tx = c.activeVenue.insideX + (Math.random() - 0.5) * 2.8;
              c.tz = c.activeVenue.insideZ + (Math.random() - 0.5) * 2.8;
              c.indoorBoost = c.activeVenue.indoor ? 0.2 : 0;
              c.stateTimer = (isStorm || isNight ? 18 : 11) + Math.random() * 14;
            } else if (c.venueStage === 1) {
              c.venueStage = 2;
              c.stateTimer = (isStorm || isNight ? 18 : 11) + Math.random() * 14;
            } else if (c.venueStage === 2) {
              c.gesturePhase += effDt * 3.2;
              armRRot = 0.68 + Math.sin(c.gesturePhase) * 0.24;
              armLRot = 0.22 + Math.cos(c.gesturePhase * 0.7) * 0.14;
              headNod = Math.sin(c.gesturePhase * 1.2) * 0.08;
              if (c.stateTimer <= 0) {
                if (isStorm && c.activeVenue.indoor) {
                  // Stay sheltered indoors longer while storm rages outside!
                  c.stateTimer = 10 + Math.random() * 10;
                } else {
                  c.venueStage = 3;
                  c.tx = c.activeVenue.doorX;
                  c.tz = c.activeVenue.doorZ;
                  c.indoorBoost = 0;
                  c.stateTimer = 10;
                }
              }
            } else {
              c.indoorBoost = 0;
              this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
            }
          } else if (c.state === 'shelter') {
            // Sheltering beneath covered boardwalk porch / awning during rain, dust, or night — face outward toward the street!
            c.heading = turnHeadingToward(c.heading, c.shelterHeading, 5.0, effDt);
            c.gesturePhase += effDt * 2.1;
            armLRot = 0.36 + Math.sin(c.gesturePhase + i) * 0.06;
            armRRot = 0.40 + Math.cos(c.gesturePhase * 0.9 + i) * 0.06;
            headNod = isStorm ? 0.12 + Math.sin(c.gesturePhase) * 0.04 : Math.sin(c.gesturePhase) * 0.05;
            if (!isMidTier) targetHeadYaw = Math.sin(c.gesturePhase * 0.55 + i) * 0.35;
            if (c.stateTimer <= 0) {
              if (isStorm) {
                c.stateTimer = 10 + Math.random() * 10;
              } else {
                this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
              }
            }
          } else if (c.state === 'converse') {
            const partner = c.partnerIdx >= 0 ? this.crowd[c.partnerIdx] : null;
            if (!isMidTier && partner && partner.alive && partner.state === 'converse') {
              const faceH = Math.atan2(-(partner.x - c.x), -(partner.z - c.z));
              c.heading = turnHeadingToward(c.heading, faceH, 7.0, effDt);
              c.gesturePhase += effDt * 4.2;
              const myTurn = Math.sin(elapsed * 0.65 + (c.partnerIdx < i ? Math.PI : 0)) > 0;
              armRRot = myTurn ? 0.65 + Math.sin(c.gesturePhase) * 0.35 : 0.14;
              armLRot = myTurn ? 0.38 + Math.cos(c.gesturePhase * 1.1) * 0.25 : 0.12;
              headNod = myTurn ? Math.sin(c.gesturePhase) * 0.08 : Math.sin(c.gesturePhase * 1.5) * 0.12;
            }
            if (c.stateTimer <= 0 || !partner || !partner.alive || partner.state !== 'converse') {
              c.partnerIdx = -1;
              this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
            }
          } else if (c.state === 'mingle') {
            const faceH = Math.atan2(-(c.mingleCenterX - c.x), -(c.mingleCenterZ - c.z));
            c.heading = turnHeadingToward(c.heading, faceH, 5.5, effDt);
            c.gesturePhase += effDt * 3.4;
            armRRot = 0.45 + Math.sin(c.gesturePhase + i) * 0.26;
            armLRot = 0.2 + Math.cos(c.gesturePhase * 0.8 + i) * 0.18;
            headNod = Math.sin(c.gesturePhase * 1.1 + i) * 0.09;
            if (c.stateTimer <= 0) {
              this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
            }
          } else if (c.state === 'patrol') {
            // Reached a patrol waypoint: pause naturally (stoic linger longer; nervous keep moving!)
            const pauseMult = c.personality === 'stoic' ? 1.55 : c.personality === 'nervous' ? 0.52 : 1.0;
            c.pauseTimer = isStorm && c.personality !== 'stoic' ? 0 : (1.6 + Math.random() * 2.8) * pauseMult;
            if (c.pauseTimer <= 0) {
              this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
            }
          } else {
            if (distPlayer < 3.4) {
              c.heading = turnHeadingToward(c.heading, Math.atan2(-(playerPos.x - c.x), -(playerPos.z - c.z)), 5.0, effDt);
            }
            if (c.stateTimer <= 0 || d <= 0.75) {
              this.chooseNextActivity(c, i, dayTimeHours, weather, isMidTier);
            }
          }

          // Even when standing outdoors (mingling/conversing/pausing), politely step clear if a horse-drawn wagon rolls close!
          if (!insidePass && wagonCount > 0) {
            for (let wi = 0; wi < wagonCount; wi++) {
              const w = wagonPositions![wi];
              const wdx = c.x - w.x;
              const wdz = c.z - w.z;
              const wDistSq = wdx * wdx + wdz * wdz;
              if (wDistSq < 3.8 * 3.8 && wDistSq > 0.01) {
                const wDist = Math.sqrt(wDistSq);
                const nx = c.x + (wdx / wDist) * 1.6 * effDt;
                const nz = c.z + (wdz / wDist) * 1.6 * effDt;
                let rx = nx;
                let rz = nz;
                if (colliders) {
                  const res = colliders.resolve(nx, nz, 0.38, c.y);
                  rx = res.x;
                  rz = res.z;
                }
                if (waterDepthAt(rx, rz, c.y) <= 0.72 && !this.isOnRailTrack(rx, rz)) {
                  c.x = rx;
                  c.z = rz;
                  c.y = groundHeightAt(c.x, c.z, c.y + 0.55);
                }
              }
            }
          }
        }
      }

      // Personality-driven subtle idle/walk expressions & attentive head glances toward Silas (Tier 0 only)!
      if (isMidTier) {
        c.headYawOffset = 0;
      } else {
        const headTrackRange = c.personality === 'friendly' ? 11.5 : 8.5;
        const headTrackRangeSq = headTrackRange * headTrackRange;
        if (c.state !== 'flee' && this.activeNpcId !== c.id) {
          if (c.personality === 'nervous') {
            // Frequent quick left/right nervous shoulder checks
            targetHeadYaw = Math.sin(elapsed * 3.8 + i * 2.1) * 0.45;
          } else if (c.personality === 'stoic' && Math.abs(stride) < 0.05) {
            targetHeadYaw = Math.sin(elapsed * 0.45 + i) * 0.26;
          }
          if (dSqPlayer < headTrackRangeSq && dSqPlayer > 0.04) {
            const toPlayerH = Math.atan2(-(playerPos.x - c.x), -(playerPos.z - c.z));
            const relYaw = wrapAngleDelta(toPlayerH, c.heading);
            if (Math.abs(relYaw) < 1.25) {
              targetHeadYaw = THREE.MathUtils.clamp(relYaw, -0.68, 0.68);
              if (c.personality === 'cheerful' && dSqPlayer < 49 && !isSitting) {
                // Cheerful wave & upbeat nod when Silas strolls past!
                armRRot = 1.85 + Math.sin(elapsed * 7.5 + i) * 0.32;
                headNod = Math.sin(elapsed * 6.0 + i) * 0.1;
              } else if (c.personality === 'friendly' && dSqPlayer < 42) {
                headNod = Math.sin(elapsed * 3.4 + i) * 0.08;
              } else if (c.personality === 'gruff' && dSqPlayer < 36) {
                headNod = -0.06;
              }
            }
          }
        }
        c.headYawOffset += (targetHeadYaw - c.headYawOffset) * Math.min(1, effDt * 5.5);
      }

      if (c.personality === 'gruff' && c.state !== 'flee') {
        armLRot *= 0.65;
        armRRot *= 0.65;
      } else if (c.personality === 'rowdy' && c.state !== 'flee') {
        stride *= 1.15;
        armLRot *= 1.22;
        armRRot *= 1.22;
      }

      const slot = i;
      const cosH = Math.cos(c.heading);
      const sinH = Math.sin(c.heading);
      const fwdX = -sinH;
      const fwdZ = -cosH;
      const bobScale =
        c.personality === 'cheerful' ? 0.058 : c.personality === 'gruff' ? 0.028 : c.personality === 'rowdy' ? 0.05 : 0.042;
      const bob = isSitting ? 0 : Math.abs(stride) * bobScale;
      const hitFlinch = c.twitchTimer > 0 ? Math.sin(c.twitchTimer * 55) * 0.16 : 0;
      const hipY = isSitting ? c.y + 0.54 : c.y + 0.9;
      const torsoY = isSitting ? c.y + 0.84 : c.y + 1.18 + bob;
      const headY = isSitting ? c.y + 1.34 : c.y + 1.68 + bob;
      const hatY = isSitting ? c.y + 1.44 : c.y + 1.78 + bob;
      const headHeading = c.heading + c.headYawOffset;

      // Torso (connected cleanly into sculpted trouser pelvis!)
      this.dummy.position.set(c.x, torsoY, c.z);
      this.dummy.rotation.set(hitFlinch, c.heading, hitFlinch * 0.5);
      this.dummy.scale.set(1.06, 1, 0.76);
      this.dummy.updateMatrix();
      this.crowdTorsoInst.setMatrixAt(slot, this.dummy.matrix);

      // Sculpted Pelvis / Hips
      this.dummy.position.set(c.x, hipY + bob * 0.4, c.z);
      this.dummy.rotation.set(hitFlinch * 0.5, c.heading, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdPelvisInst.setMatrixAt(slot, this.dummy.matrix);

      // Head (with smooth player glance & talking/listening nod!)
      this.dummy.position.set(c.x, headY, c.z);
      this.dummy.rotation.set(headNod + hitFlinch, headHeading, 0);
      this.dummy.scale.set(0.9, 1.04, 0.95);
      this.dummy.updateMatrix();
      this.crowdHeadInst.setMatrixAt(slot, this.dummy.matrix);

      // Western Hat (follows head yaw & nod snugly on brow with 3 distinct frontier silhouettes: Stetson / Gambler / Bowler!)
      this.dummy.position.set(c.x, hatY, c.z);
      this.dummy.rotation.set(headNod, headHeading, 0);
      if (c.hatStyle === 1) {
        this.dummy.scale.set(1.08, 0.76, 1.08); // Wide flat-brim gambler hat
      } else if (c.hatStyle === 2) {
        this.dummy.scale.set(0.76, 1.16, 0.8); // Compact frontier bowler hat
      } else {
        this.dummy.scale.set(1.0, 1.0, 1.04); // Classic pinched Stetson
      }
      this.dummy.updateMatrix();
      this.crowdHatInst.setMatrixAt(slot, this.dummy.matrix);

      // Articulated Left & Right Legs (Hip-pivoted Contoured Thighs + Knee-pivoted Sculpted Calves & Cowboy Boots!)
      const thighLRot = isSitting ? 1.46 : stride;
      const thighRRot = isSitting ? 1.46 : -stride;
      const shinLRot = isSitting ? -0.05 : stride - (Math.max(0, -stride * 0.65) + Math.abs(stride) * 0.18);
      const shinRRot = isSitting ? -0.05 : -stride - (Math.max(0, stride * 0.65) + Math.abs(stride) * 0.18);
      const thighLen = 0.44;

      const hipLX = c.x - cosH * 0.108;
      const hipLZ = c.z + sinH * 0.108;
      this.dummy.position.set(hipLX, hipY, hipLZ);
      this.dummy.rotation.set(thighLRot, c.heading, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdThighLInst.setMatrixAt(slot, this.dummy.matrix);

      const kneeLX = hipLX + fwdX * (thighLen * Math.sin(thighLRot));
      const kneeLY = hipY - thighLen * Math.cos(thighLRot);
      const kneeLZ = hipLZ + fwdZ * (thighLen * Math.sin(thighLRot));
      this.dummy.position.set(kneeLX, kneeLY, kneeLZ);
      this.dummy.rotation.set(shinLRot, c.heading, 0);
      this.dummy.updateMatrix();
      this.crowdShinLInst.setMatrixAt(slot, this.dummy.matrix);

      const hipRX = c.x + cosH * 0.108;
      const hipRZ = c.z - sinH * 0.108;
      this.dummy.position.set(hipRX, hipY, hipRZ);
      this.dummy.rotation.set(thighRRot, c.heading, 0);
      this.dummy.updateMatrix();
      this.crowdThighRInst.setMatrixAt(slot, this.dummy.matrix);

      const kneeRX = hipRX + fwdX * (thighLen * Math.sin(thighRRot));
      const kneeRY = hipY - thighLen * Math.cos(thighRRot);
      const kneeRZ = hipRZ + fwdZ * (thighLen * Math.sin(thighRRot));
      this.dummy.position.set(kneeRX, kneeRY, kneeRZ);
      this.dummy.rotation.set(shinRRot, c.heading, 0);
      this.dummy.updateMatrix();
      this.crowdShinRInst.setMatrixAt(slot, this.dummy.matrix);

      // Left Arm (expressive talking gestures, lap resting when seated, storm hunch & panicked fleeing!)
      this.dummy.position.set(c.x - cosH * 0.24, torsoY, c.z + sinH * 0.24);
      this.dummy.rotation.set(armLRot, c.heading, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdArmLInst.setMatrixAt(slot, this.dummy.matrix);

      // Right Arm
      this.dummy.position.set(c.x + cosH * 0.24, torsoY, c.z - sinH * 0.24);
      this.dummy.rotation.set(armRRot, c.heading, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdArmRInst.setMatrixAt(slot, this.dummy.matrix);
    }

    if (anyMatrixUpdated) {
      for (let k = 0; k < this.crowdInsts.length; k++) {
        const inst = this.crowdInsts[k];
        inst.count = totalCrowdCount;
        inst.instanceMatrix.needsUpdate = true;
      }
    }

    // Trigger authentic saloon ragtime piano notes when inside any bar/saloon with a living pianist!
    let playPianoNote = false;
    if (nearPianist) {
      this.pianoNoteTimer -= safeDt;
      if (this.pianoNoteTimer <= 0) {
        this.pianoNoteTimer = 0.26;
        playPianoNote = true;
      }
    }
    this.updateResult.playPianoNote = playPianoNote;
    this.updateResult.nearPianist = nearPianist;
    return this.updateResult;
  }

  private applyHeroActorPose(a: NpcActor) {
    a.group.visible = true;
    a.group.rotation.order = 'YXZ';
    if (!a.alive) {
      a.fallProgress = 1;
      a.group.position.set(
        a.position.x,
        groundHeightAt(a.position.x, a.position.z) + (a.def.indoorFloorBoost ?? 0) + 0.12,
        a.position.z
      );
      a.group.rotation.set(-(Math.PI * 0.48), a.fallYaw, 0);
      a.leftArm.rotation.set(-0.6, 0, -0.5);
      a.rightArm.rotation.set(-0.4, 0, 0.55);
      return;
    }
    a.group.position.set(a.position.x, a.position.y, a.position.z);
    a.group.rotation.set(0, a.heading, 0);
    a.torso.rotation.set(0, 0, 0);
    a.head.rotation.set(0, 0, 0);
    if (a.def.role === 'pianist') {
      a.leftLeg.position.y = 0.54;
      a.rightLeg.position.y = 0.54;
      a.leftLeg.rotation.set(1.46, 0, 0);
      a.rightLeg.rotation.set(1.46, 0, 0);
      a.leftShin.rotation.set(-1.42, 0, 0);
      a.rightShin.rotation.set(-1.42, 0, 0);
      a.torso.position.y = 0.62;
      a.leftArm.rotation.set(0.4, 0, 0);
      a.rightArm.rotation.set(0.4, 0, 0);
    } else {
      a.leftLeg.position.y = 0.9;
      a.rightLeg.position.y = 0.9;
      a.leftLeg.rotation.set(0, 0, 0);
      a.rightLeg.rotation.set(0, 0, 0);
      a.leftShin.rotation.set(0, 0, 0);
      a.rightShin.rotation.set(0, 0, 0);
      a.torso.position.y = 0.94;
      a.leftArm.rotation.set(0.05, 0, 0);
      a.rightArm.rotation.set(0.05, 0, 0);
    }
  }

  private syncCrowdInstanceMatrix(slot: number) {
    const c = this.crowd[slot];
    if (!c) return;
    if (c.state === 'station_aboard') {
      this.hideCrowdSlot(slot);
      return;
    }
    if (!c.alive) {
      const f = c.fallProgress;
      const fx = -Math.sin(c.fallYaw);
      const fz = -Math.cos(c.fallYaw);
      const rx = Math.cos(c.fallYaw);
      const rz = -Math.sin(c.fallYaw);
      const baseY = c.y + 0.16;

      this.dummy.position.set(c.x + fx * 0.92 * f, THREE.MathUtils.lerp(c.y + 1.18, baseY + 0.04, f), c.z + fz * 0.92 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw, 0);
      this.dummy.scale.set(1.06, 1, 0.76);
      this.dummy.updateMatrix();
      this.crowdTorsoInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x + fx * 0.68 * f, THREE.MathUtils.lerp(c.y + 0.9, baseY + 0.02, f), c.z + fz * 0.68 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdPelvisInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x + fx * 1.44 * f, THREE.MathUtils.lerp(c.y + 1.68, baseY, f), c.z + fz * 1.44 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.46), c.fallYaw + 0.25, 0);
      this.dummy.scale.set(0.9, 1.04, 0.95);
      this.dummy.updateMatrix();
      this.crowdHeadInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x + fx * 1.78 * f + rx * 0.28 * f, THREE.MathUtils.lerp(c.y + 1.78, c.y + 0.04, f), c.z + fz * 1.78 * f + rz * 0.28 * f);
      this.dummy.rotation.set(0.18 * f, c.fallYaw + 1.1, 0.22 * f);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdHatInst.setMatrixAt(slot, this.dummy.matrix);

      const hipLy = THREE.MathUtils.lerp(c.y + 0.9, baseY, f);
      this.dummy.position.set(c.x - rx * 0.12 + fx * 0.64 * f, hipLy, c.z - rz * 0.12 + fz * 0.64 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw + 0.14, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdThighLInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x - rx * 0.17 + fx * 0.22 * f, THREE.MathUtils.lerp(c.y + 0.46, baseY, f), c.z - rz * 0.17 + fz * 0.22 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw + 0.22, 0);
      this.dummy.updateMatrix();
      this.crowdShinLInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x + rx * 0.12 + fx * 0.64 * f, hipLy, c.z + rz * 0.12 + fz * 0.64 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw - 0.18, 0);
      this.dummy.updateMatrix();
      this.crowdThighRInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x + rx * 0.18 + fx * 0.22 * f, THREE.MathUtils.lerp(c.y + 0.46, baseY, f), c.z + rz * 0.18 + fz * 0.22 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw - 0.26, 0);
      this.dummy.updateMatrix();
      this.crowdShinRInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x - rx * 0.34 + fx * 0.95 * f, THREE.MathUtils.lerp(c.y + 1.18, baseY, f), c.z - rz * 0.34 + fz * 0.95 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw + 0.65, 0.4 * f);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdArmLInst.setMatrixAt(slot, this.dummy.matrix);

      this.dummy.position.set(c.x + rx * 0.34 + fx * 0.95 * f, THREE.MathUtils.lerp(c.y + 1.18, baseY, f), c.z + rz * 0.34 + fz * 0.95 * f);
      this.dummy.rotation.set(-f * (Math.PI * 0.48), c.fallYaw - 0.65, -0.4 * f);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.crowdArmRInst.setMatrixAt(slot, this.dummy.matrix);
      return;
    }

    const isSitting = c.state === 'station_sit' && c.benchSeat !== null && Math.hypot(c.tx - c.x, c.tz - c.z) <= 0.55;
    const cosH = Math.cos(c.heading);
    const sinH = Math.sin(c.heading);
    const fwdX = -sinH;
    const fwdZ = -cosH;
    const hipY = isSitting ? c.y + 0.54 : c.y + 0.9;
    const torsoY = isSitting ? c.y + 0.84 : c.y + 1.18;
    const headY = isSitting ? c.y + 1.34 : c.y + 1.68;
    const hatY = isSitting ? c.y + 1.44 : c.y + 1.78;

    this.dummy.position.set(c.x, torsoY, c.z);
    this.dummy.rotation.set(0, c.heading, 0);
    this.dummy.scale.set(1.06, 1, 0.76);
    this.dummy.updateMatrix();
    this.crowdTorsoInst.setMatrixAt(slot, this.dummy.matrix);

    this.dummy.position.set(c.x, hipY, c.z);
    this.dummy.rotation.set(0, c.heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.crowdPelvisInst.setMatrixAt(slot, this.dummy.matrix);

    this.dummy.position.set(c.x, headY, c.z);
    this.dummy.rotation.set(0, c.heading, 0);
    this.dummy.scale.set(0.9, 1.04, 0.95);
    this.dummy.updateMatrix();
    this.crowdHeadInst.setMatrixAt(slot, this.dummy.matrix);

    this.dummy.position.set(c.x, hatY, c.z);
    this.dummy.rotation.set(0, c.heading, 0);
    if (c.hatStyle === 1) this.dummy.scale.set(1.08, 0.76, 1.08);
    else if (c.hatStyle === 2) this.dummy.scale.set(0.76, 1.16, 0.8);
    else this.dummy.scale.set(1.0, 1.0, 1.04);
    this.dummy.updateMatrix();
    this.crowdHatInst.setMatrixAt(slot, this.dummy.matrix);

    const thighRot = isSitting ? 1.46 : 0;
    const shinRot = isSitting ? -0.05 : 0;
    const thighLen = 0.44;
    const hipLX = c.x - cosH * 0.108;
    const hipLZ = c.z + sinH * 0.108;
    this.dummy.position.set(hipLX, hipY, hipLZ);
    this.dummy.rotation.set(thighRot, c.heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.crowdThighLInst.setMatrixAt(slot, this.dummy.matrix);

    this.dummy.position.set(
      hipLX + fwdX * (thighLen * Math.sin(thighRot)),
      hipY - thighLen * Math.cos(thighRot),
      hipLZ + fwdZ * (thighLen * Math.sin(thighRot))
    );
    this.dummy.rotation.set(shinRot, c.heading, 0);
    this.dummy.updateMatrix();
    this.crowdShinLInst.setMatrixAt(slot, this.dummy.matrix);

    const hipRX = c.x + cosH * 0.108;
    const hipRZ = c.z - sinH * 0.108;
    this.dummy.position.set(hipRX, hipY, hipRZ);
    this.dummy.rotation.set(thighRot, c.heading, 0);
    this.dummy.updateMatrix();
    this.crowdThighRInst.setMatrixAt(slot, this.dummy.matrix);

    this.dummy.position.set(
      hipRX + fwdX * (thighLen * Math.sin(thighRot)),
      hipY - thighLen * Math.cos(thighRot),
      hipRZ + fwdZ * (thighLen * Math.sin(thighRot))
    );
    this.dummy.rotation.set(shinRot, c.heading, 0);
    this.dummy.updateMatrix();
    this.crowdShinRInst.setMatrixAt(slot, this.dummy.matrix);

    const armRot = isSitting ? 0.56 : 0.05;
    this.dummy.position.set(c.x - cosH * 0.24, torsoY, c.z + sinH * 0.24);
    this.dummy.rotation.set(armRot, c.heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.crowdArmLInst.setMatrixAt(slot, this.dummy.matrix);

    this.dummy.position.set(c.x + cosH * 0.24, torsoY, c.z - sinH * 0.24);
    this.dummy.rotation.set(armRot, c.heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.crowdArmRInst.setMatrixAt(slot, this.dummy.matrix);
  }

  /**
   * Exports EVERY Hero NPC and EVERY Crowd NPC (location, heading, life/HP, AI state, flee timer)
   * so saves capture the entire living world state.
   */
  exportNpcState(): NpcWorldSaveSnapshot {
    const heroes: HeroNpcSaveEntry[] = new Array(this.actors.length);
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      heroes[i] = {
        id: a.def.id,
        x: a.position.x,
        y: a.position.y,
        z: a.position.z,
        heading: a.heading,
        alive: a.alive,
        hp: a.hp,
      };
    }
    const crowds: CrowdNpcSaveEntry[] = new Array(this.crowd.length);
    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      crowds[i] = {
        x: c.x,
        y: c.y,
        z: c.z,
        heading: c.heading,
        alive: c.alive,
        state: c.state,
        fleeTimer: c.state === 'flee' ? c.stateTimer : 0,
      };
    }
    return { heroes, crowds };
  }

  /**
   * Resets EVERY Hero NPC (conductors, shopkeepers, townsfolk) and EVERY Crowd NPC back to
   * full health, alive, upright, and original spawn coordinates immediately on frame 0.
   */
  resetAllNpcs() {
    this.closeDialogue();
    this.lastGunshotAge = 999;
    this.crowdFrameCounter = 0;
    this.benchOccupied.clear();

    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      a.position.set(a.spawnX, a.spawnY, a.spawnZ);
      a.heading = a.spawnHeading;
      a.hp = a.maxHp;
      a.alive = true;
      a.fallProgress = 0;
      a.fallYaw = a.spawnHeading;
      a.twitchTimer = 0;
      a.fleeTimer = 0;
      a.alertTimer = 0;
      a.interactTimer = 0;
      a.headYaw = 0;
      a.headPitch = 0;
      a.patrolIndex = 0;
      a.waitTimer = 1.5;
      a.walkPhase = 0;
      this.applyHeroActorPose(a);
    }

    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      c.x = c.spawnX;
      c.y = c.spawnY;
      c.z = c.spawnZ;
      c.heading = c.spawnHeading;
      c.headYawOffset = 0;
      c.tx = c.spawnTx;
      c.tz = c.spawnTz;
      c.state = c.spawnState;
      c.stateTimer = c.state === 'station_aboard' ? 0 : 10 + (i % 9);
      c.indoorBoost = c.spawnIndoorBoost;
      c.venueStage = c.spawnVenueStage;
      c.activeVenue = c.spawnActiveVenue;
      c.stationZoneIdx = c.spawnStationZoneIdx;
      c.destStationZoneIdx = c.spawnStationZoneIdx;
      c.platformSide = c.spawnPlatformSide;
      c.benchSeat = c.spawnBenchSeat;
      c.benchIdx = c.spawnBenchIdx;
      if (c.stationZoneIdx >= 0 && c.benchIdx >= 0) {
        this.benchOccupied.set(`${c.stationZoneIdx}_${c.benchIdx}`, true);
      }
      c.boardTrainId = null;
      c.partnerIdx = -1;
      c.pauseTimer = 0;
      c.stuckTimer = 0;
      c.hp = c.maxHp;
      c.alive = true;
      c.fallProgress = 0;
      c.fallYaw = c.spawnHeading;
      c.twitchTimer = 0;
      c.interactTimer = 0;
      c.wasVirtual = false;
      c.stationFleeOffRamp = false;
      c.stationFleeSign = 1;
      this.syncCrowdInstanceMatrix(i);
    }

    const fullCount = this.crowd.length;
    for (let k = 0; k < this.crowdInsts.length; k++) {
      const inst = this.crowdInsts[k];
      inst.count = fullCount;
      inst.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Restores full Hero + Crowd NPC world state from a SaveSnapshot.
   * Always resets all NPCs first so killed conductors/townsfolk cleanly revive when reverting to an earlier save!
   */
  restoreNpcState(snap?: NpcWorldSaveSnapshot | null) {
    this.resetAllNpcs();
    if (!snap) return;

    if (Array.isArray(snap.heroes) && snap.heroes.length > 0) {
      const heroMap = new Map<string, HeroNpcSaveEntry>();
      for (let i = 0; i < snap.heroes.length; i++) {
        const h = snap.heroes[i];
        if (h && typeof h.id === 'string') heroMap.set(h.id, h);
      }
      for (let i = 0; i < this.actors.length; i++) {
        const a = this.actors[i];
        const entry = heroMap.get(a.def.id);
        if (!entry) continue;
        if (Number.isFinite(entry.x) && Number.isFinite(entry.z)) {
          const safeY = Number.isFinite(entry.y)
            ? entry.y
            : a.def.fixedY !== undefined
            ? a.def.fixedY
            : groundHeightAt(entry.x, entry.z) + (a.def.indoorFloorBoost ?? 0);
          a.position.set(entry.x, safeY, entry.z);
        }
        if (Number.isFinite(entry.heading)) a.heading = entry.heading;
        a.alive = entry.alive !== false;
        a.hp = a.alive ? (Number.isFinite(entry.hp) ? Math.max(1, Math.min(a.maxHp, entry.hp)) : a.maxHp) : 0;
        a.fallProgress = a.alive ? 0 : 1;
        a.fallYaw = a.heading;
        a.fleeTimer = 0;
        a.alertTimer = 0;
        a.twitchTimer = 0;
        a.interactTimer = 0;
        this.applyHeroActorPose(a);
      }
    }

    if (Array.isArray(snap.crowds) && snap.crowds.length > 0) {
      const validStates = new Set<CrowdAiState>([
        'stroll',
        'patrol',
        'converse',
        'mingle',
        'visit_venue',
        'shelter',
        'station_sit',
        'station_wait',
        'station_stroll',
        'station_board',
        'station_aboard',
        'flee',
        'dead',
      ]);
      const count = Math.min(this.crowd.length, snap.crowds.length);
      for (let i = 0; i < count; i++) {
        const c = this.crowd[i];
        const entry = snap.crowds[i];
        if (!entry) continue;
        if (Number.isFinite(entry.x) && Number.isFinite(entry.z)) {
          c.x = entry.x;
          c.z = entry.z;
          c.y = Number.isFinite(entry.y) ? entry.y : groundHeightAt(c.x, c.z) + c.indoorBoost;
        }
        if (Number.isFinite(entry.heading)) c.heading = entry.heading;
        c.alive = entry.alive !== false;

        if (!c.alive) {
          c.hp = 0;
          c.state = 'dead';
          c.fallProgress = 1;
          c.fallYaw = c.heading;
          if (c.stationZoneIdx >= 0 && c.benchIdx >= 0) {
            this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
            c.benchSeat = null;
            c.benchIdx = -1;
          }
        } else {
          c.hp = c.maxHp;
          c.fallProgress = 0;
          let nextState: CrowdAiState = validStates.has(entry.state as CrowdAiState)
            ? (entry.state as CrowdAiState)
            : c.stationZoneIdx >= 0
            ? 'station_wait'
            : 'stroll';
          if (nextState === 'dead') nextState = c.stationZoneIdx >= 0 ? 'station_wait' : 'stroll';
          if (nextState === 'converse') nextState = 'stroll';
          if (nextState === 'station_board') nextState = 'station_wait';
          if (nextState === 'station_sit' && (!c.benchSeat || Math.hypot(c.benchSeat.x - c.x, c.benchSeat.z - c.z) > 1.2)) {
            nextState = 'station_wait';
          }
          if (nextState === 'flee') {
            const ft = Number.isFinite(entry.fleeTimer) ? entry.fleeTimer : 0;
            if (ft > 0.25) {
              c.state = 'flee';
              c.stateTimer = Math.min(20, ft);
              c.fleeDirX = -Math.sin(c.heading);
              c.fleeDirZ = -Math.cos(c.heading);
              if (c.stationZoneIdx >= 0 && c.benchIdx >= 0) {
                this.benchOccupied.delete(`${c.stationZoneIdx}_${c.benchIdx}`);
                c.benchSeat = null;
                c.benchIdx = -1;
              }
            } else {
              c.state = c.stationZoneIdx >= 0 ? 'station_wait' : 'stroll';
            }
          } else {
            c.state = nextState;
          }
          // Detect whether a restored station passenger is off-platform so they walk back via the ramp smoothly
          if (c.stationZoneIdx >= 0) {
            const zone = this.stationZones[c.stationZoneIdx];
            if (zone) {
              const zdx = c.x - zone.cx;
              const zdz = c.z - zone.cz;
              const cLx = zdx * zone.cosR - zdz * zone.sinR;
              const cLz = zdx * zone.sinR + zdz * zone.cosR;
              c.stationFleeOffRamp =
                Math.abs(cLz) > zone.halfLen + 1.5 ||
                c.platformSide * cLx > zone.platCenterX + zone.platHalfW + 1.0;
            }
          }
        }
        this.syncCrowdInstanceMatrix(i);
      }

      const fullCount = this.crowd.length;
      for (let k = 0; k < this.crowdInsts.length; k++) {
        const inst = this.crowdInsts[k];
        inst.count = fullCount;
        inst.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /**
   * Compatibility no-op: artificial NPC population throttling has been removed so 100% of
   * town citizens and station passengers within the active draw distance are always loaded.
   */
  setPopulationPercent(_percent = 100) {
    const fullCount = this.crowd.length;
    for (let k = 0; k < this.crowdInsts.length; k++) {
      this.crowdInsts[k].count = fullCount;
    }
  }

  applyCameraCulling(
    isInView: (cx: number, cy: number, cz: number, radius: number, maxDist?: number) => boolean,
    enabled: boolean,
    maxDist = 300
  ) {
    const npcMaxDist = Math.max(0, maxDist);
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!enabled || this.activeNpcId === a.def.id) {
        a.group.visible = true;
      } else if (npcMaxDist <= 0) {
        a.group.visible = false;
      } else {
        a.group.visible = isInView(a.position.x, a.position.y + 1.0, a.position.z, 2.2, npcMaxDist);
      }
    }
    // Load & render 100% of crowd instanced meshes whenever any town district or station is inside drawDistance
    // (or always when culling is disabled, e.g. Photo Mode); cleanly cull when all districts/stations are out of range.
    const hasActiveCrowd = this.crowd.length > 0 && (!enabled || npcMaxDist > 0);
    let anyCrowdVisible = hasActiveCrowd && (!enabled || this.activeNpcId !== null);
    if (hasActiveCrowd && !anyCrowdVisible) {
      for (let s = 0; s < this.districtCullSpheres.length; s++) {
        const sp = this.districtCullSpheres[s];
        if (isInView(sp.cx, sp.cy, sp.cz, sp.rad, npcMaxDist)) {
          anyCrowdVisible = true;
          break;
        }
      }
    }
    if (hasActiveCrowd && !anyCrowdVisible) {
      for (let z = 0; z < this.stationZones.length; z++) {
        const st = this.stationZones[z];
        if (isInView(st.cx, st.deckY + 3, st.cz, st.halfLen + 22, npcMaxDist)) {
          anyCrowdVisible = true;
          break;
        }
      }
    }
    const fullCount = this.crowd.length;
    for (let k = 0; k < this.crowdInsts.length; k++) {
      const inst = this.crowdInsts[k];
      inst.count = fullCount;
      inst.visible = anyCrowdVisible;
    }
  }

  dispose() {
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      a.group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      this.scene.remove(a.group);
    }
    for (let k = 0; k < this.crowdInsts.length; k++) {
      const inst = this.crowdInsts[k];
      inst.geometry.dispose();
      (inst.material as THREE.Material).dispose();
      this.scene.remove(inst);
    }
    for (let t = 0; t < this.sharedTextures.length; t++) {
      this.sharedTextures[t].dispose();
    }
    this.sharedTextures.length = 0;
    this.faceTextures.rugged = null;
    this.faceTextures.mustache = null;
    this.faceTextures.clean = null;
    this.faceTextures.weathered = null;
    this.torsoTexture = null;
    this.crowdInsts.length = 0;
    this.districtCullSpheres.length = 0;
    this.benchOccupied.clear();
    this.actors = [];
    this.crowd = [];
  }
}
