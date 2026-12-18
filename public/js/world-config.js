export const WORLD_RADIUS = 115;

export const STORAGE_SAVE_KEY = 'anime_openworld_save_v1';

export const HEROES = [
  {
    id: 'mask_blue',
    name: 'Cyber Zero',
    tag: 'Auto-Rig GLB',
    icon: '😷',
    speed: 9.2,
    maxHp: 120,
    modelUrl: './assets/models/3d-anime-character-with-mask-and-blue-accents.glb',
  },
  {
    id: 'papercraft',
    name: 'Paper Kai',
    tag: 'Auto-Rig GLB',
    icon: '🧊',
    speed: 9.4,
    maxHp: 110,
    modelUrl: './assets/models/3d-layered-papercraft-anime-boy-figure.glb',
  },
  {
    id: 'demon',
    name: 'Demon King',
    tag: 'Auto-Rig GLB',
    icon: '👹',
    speed: 9.0,
    maxHp: 150,
    modelUrl: './assets/models/3d-anime-male-character-with-demon-mask-and-horns.glb',
  },
  {
    id: 'rifle_girl',
    name: 'Yuki Tactical',
    tag: 'Auto-Rig GLB',
    icon: '🔫',
    speed: 9.3,
    maxHp: 120,
    modelUrl: './assets/models/3d-anime-schoolgirl-holding-assault-rifle.glb',
  },
  {
    id: 'bomber',
    name: 'Ren Street',
    tag: 'Auto-Rig GLB',
    icon: '🧥',
    speed: 9.4,
    maxHp: 120,
    modelUrl: './assets/models/3d-anime-character-in-bomber-jacket-and-jeans.glb',
  },
  {
    id: 'hoodie',
    name: 'Kira Shadow',
    tag: 'Auto-Rig GLB',
    icon: '🖤',
    speed: 9.8,
    maxHp: 115,
    modelUrl: './assets/models/3d-anime-girl-in-black-hoodie-and-cargo-pants.glb',
  },
  {
    id: 'blonde_dress',
    name: 'Aria Royal',
    tag: 'Auto-Rig GLB',
    icon: '🤍',
    speed: 8.9,
    maxHp: 140,
    modelUrl: './assets/models/3d-anime-character-with-long-blonde-hair-and-white-dress.glb',
  },
  {
    id: 'school_boy',
    name: 'Sora Hero',
    tag: 'Auto-Rig GLB',
    icon: '🎒',
    speed: 9.1,
    maxHp: 120,
    modelUrl: './assets/models/3d-anime-boy-in-school-uniform.glb',
  },
  {
    id: 'brown_hair',
    name: 'Mei Sakura',
    tag: 'Auto-Rig GLB',
    icon: '🌸',
    speed: 9.2,
    maxHp: 120,
    modelUrl: './assets/models/3d-anime-girl-with-long-brown-hair.glb',
  },
  {
    id: 'pigtails',
    name: 'Hana Twin',
    tag: 'Auto-Rig GLB',
    icon: '🎀',
    speed: 9.5,
    maxHp: 115,
    modelUrl: './assets/models/3d-anime-schoolgirl-with-pigtails.glb',
  },
  {
    id: 'casual',
    name: 'Haru Dash',
    tag: 'Auto-Rig GLB',
    icon: '👟',
    speed: 9.3,
    maxHp: 120,
    modelUrl: './assets/models/3d-anime-character-in-casual-clothing.glb',
  },
  {
    id: 'sophia',
    name: 'Sophia 3D',
    tag: 'FBX Animated',
    icon: '👑',
    speed: 9.1,
    maxHp: 130,
    fbxUrl: './assets/sophia/sophia.fbx',
  },
  {
    id: 'ninja',
    name: 'Shadow Ninja',
    tag: 'Rigged 3D',
    icon: '🥷',
    speed: 9.7,
    maxHp: 120,
  },
];

export const WEAPONS = {
  fist: {
    id: 'fist',
    name: 'Combat Strike',
    icon: '👊',
    fireRate: 0.36,
    damage: 32,
    range: 3.4,
    spread: 0,
    projectile: false,
  },
  glock: {
    id: 'glock',
    name: 'Glock-17',
    icon: '🔫',
    fireRate: 0.24,
    damage: 36,
    range: 55,
    speed: 78,
    spread: 0.025,
    projectile: true,
    fbxUrl: './assets/weapons/glock17.fbx',
  },
  ak47: {
    id: 'ak47',
    name: 'AK-47 Rifle',
    icon: '💥',
    fireRate: 0.12,
    damage: 28,
    range: 70,
    speed: 92,
    spread: 0.055,
    projectile: true,
  },
};

export const WEAPON_ORDER = ['fist', 'glock', 'ak47'];

export const VEHICLES_CONFIG = {
  sedan: {
    kind: 'sedan',
    name: 'Anime GT Sedan',
    icon: '🚘',
    maxSpeed: 31,
    reverseSpeed: 12,
    accel: 22,
    turnRate: 2.6,
    radius: 2.1,
    maxHp: 260,
    seatOffset: { x: 0, y: 0.65, z: -0.1 },
    glbUrl: './assets/models/3d-modified-dark-blue-sedan-with-anime-decals.glb',
    targetLength: 4.9,
  },
  tank: {
    kind: 'tank',
    name: 'Panzer-X Tank',
    icon: '🛡️',
    maxSpeed: 19,
    reverseSpeed: 10,
    accel: 14,
    turnRate: 1.75,
    radius: 2.75,
    maxHp: 600,
    cannonCooldown: 1.35,
    cannonDamage: 120,
    cannonBlastRadius: 8.5,
    seatOffset: { x: 0, y: 1.85, z: -0.2 },
  },
  sport: {
    kind: 'sport',
    name: 'R8 Crimson',
    icon: '🏎️',
    maxSpeed: 37,
    reverseSpeed: 14,
    accel: 27,
    turnRate: 2.9,
    radius: 2.0,
    maxHp: 220,
    seatOffset: { x: 0, y: 0.58, z: -0.15 },
  },
};

export const LIGHTING_MODES = {
  day: {
    id: 'day',
    label: '☀️ Day',
    skyTop: '#0284c7',
    skyMid: '#38bdf8',
    skyBot: '#bae6fd',
    fogColor: 0x7dd3fc,
    fogDensity: 0.0032,
    hemiSky: 0xfffbeb,
    hemiGround: 0x475569,
    hemiIntensity: 1.35,
    sunColor: 0xfffbeb,
    sunIntensity: 2.15,
    lampGlow: 0.25,
    windowGlow: 0.12,
    headlightIntensity: 0.4,
    exposure: 1.15,
  },
  sunset: {
    id: 'sunset',
    label: '🌆 Sunset',
    skyTop: '#31105e',
    skyMid: '#ea580c',
    skyBot: '#fed7aa',
    fogColor: 0xfb923c,
    fogDensity: 0.0042,
    hemiSky: 0xfdba74,
    hemiGround: 0x31105e,
    hemiIntensity: 1.05,
    sunColor: 0xffedd5,
    sunIntensity: 1.75,
    lampGlow: 1.15,
    windowGlow: 0.85,
    headlightIntensity: 1.8,
    exposure: 1.08,
  },
  night: {
    id: 'night',
    label: '🌃 Night',
    skyTop: '#020617',
    skyMid: '#0f172a',
    skyBot: '#1e1b4b',
    fogColor: 0x0b1228,
    fogDensity: 0.0048,
    hemiSky: 0x4f46e5,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.72,
    sunColor: 0x93c5fd,
    sunIntensity: 0.85,
    lampGlow: 2.2,
    windowGlow: 1.65,
    headlightIntensity: 4.5,
    exposure: 1.18,
  },
};

export const LIGHT_MODE_ORDER = ['day', 'sunset', 'night'];

// Static City Architecture Layout (aligned clear of main North-South x=0 & East-West z=0 Highways!)
export const CITY_BUILDINGS = [
  // NW Neon Business Block
  { x: -24, z: -24, w: 14, d: 14, h: 24, palette: 'cyan' },
  { x: -46, z: -24, w: 14, d: 16, h: 18, palette: 'pink' },
  { x: -24, z: -46, w: 16, d: 14, h: 28, palette: 'gold' },
  { x: -48, z: -48, w: 16, d: 16, h: 14, palette: 'cyan' },

  // NE Tech & Anime Plaza
  { x: 24, z: -24, w: 14, d: 14, h: 26, palette: 'pink' },
  { x: 46, z: -24, w: 14, d: 14, h: 19, palette: 'gold' },
  { x: 24, z: -48, w: 15, d: 15, h: 32, palette: 'cyan' },
  { x: 48, z: -48, w: 14, d: 14, h: 16, palette: 'pink' },

  // SW Showroom & Drift Quarter
  { x: -24, z: 24, w: 14, d: 14, h: 20, palette: 'gold' },
  { x: -48, z: 24, w: 16, d: 14, h: 15, palette: 'cyan' },
  { x: -24, z: 48, w: 14, d: 16, h: 22, palette: 'pink' },

  // SE Military / Bunker Hangars (Tank Yard nearby!)
  { x: 26, z: 26, w: 16, d: 12, h: 10, palette: 'military' },
  { x: 52, z: 26, w: 14, d: 14, h: 12, palette: 'military' },
  { x: 26, z: 52, w: 14, d: 14, h: 16, palette: 'gold' },
];

export const STUNT_RAMPS = [
  { x: 0, z: -32, w: 7, l: 10, h: 3.2, dir: 'north' },
  { x: 34, z: 0, w: 7, l: 10, h: 3.0, dir: 'east' },
  { x: -64, z: 0, w: 8, l: 11, h: 3.8, dir: 'west' },
];

export const VENDING_SPOTS = [
  { x: -13.5, z: -13.5, rotY: Math.PI * 0.25 },
  { x: 13.5, z: -13.5, rotY: -Math.PI * 0.25 },
];

export const INITIAL_VEHICLES = [
  { id: 'veh_sedan_1', kind: 'sedan', x: -7, z: 12, yaw: 0 },
  { id: 'veh_tank_1', kind: 'tank', x: 16, z: 18, yaw: -Math.PI * 0.75 },
  { id: 'veh_sport_1', kind: 'sport', x: 8, z: -10, yaw: Math.PI },
  { id: 'veh_sedan_2', kind: 'sedan', x: -36, z: 4, yaw: Math.PI * 0.5 },
  { id: 'veh_tank_2', kind: 'tank', x: 40, z: 42, yaw: Math.PI },
];

export const STREET_LAMP_POSITIONS = [
  [-11, -18], [11, -18],
  [-11, -40], [11, -40],
  [-11, -64], [11, -64],
  [-11, 18], [11, 18],
  [-11, 40], [11, 40],
  [-11, 64], [11, 64],
  [-18, -11], [-18, 11],
  [-40, -11], [-40, 11],
  [-64, -11], [-64, 11],
  [18, -11], [18, 11],
  [40, -11], [40, 11],
  [64, -11], [64, 11],
];

export const MISSIONS = [
  { id: 'bots_5', title: 'City Patrol Sweep', desc: 'Defeat 5 Rogue Bots with Glock, AK-47 or Tank', target: 5, rewardCoins: 200 },
  { id: 'crates_6', title: 'Supply Smash', desc: 'Break 6 Supply Crates & Explosive Barrels', target: 6, rewardCoins: 180 },
  { id: 'tank_3', title: 'Tank Rampage', desc: 'Drive a Panzer-X Tank & fire 3 Cannon Shells', target: 3, rewardCoins: 250 },
];
