import * as THREE from 'three';

export const WORLD_COLORS = {
  skyTop: '#5caef8',
  skyMid: '#92c7fb',
  skyHorizon: '#e5cffb',
  fog: '#e4cef8',
} as const;

export const WORLD_MATERIALS = {
  // Distance & Sky Atmosphere
  cloudBright: new THREE.MeshStandardMaterial({
    color: '#fcf7ff',
    roughness: 0.96,
    metalness: 0.0,
    emissive: '#ecdfff',
    emissiveIntensity: 0.16,
  }),
  cloudSoft: new THREE.MeshStandardMaterial({
    color: '#ede0fb',
    roughness: 0.98,
    metalness: 0.0,
    emissive: '#d6bff2',
    emissiveIntensity: 0.12,
  }),
  mountainNear: new THREE.MeshStandardMaterial({
    color: '#c8aceb',
    roughness: 0.96,
    metalness: 0.0,
  }),
  mountainFar: new THREE.MeshStandardMaterial({
    color: '#dfc9f8',
    roughness: 0.98,
    metalness: 0.0,
  }),
  ruinMist: new THREE.MeshStandardMaterial({
    color: '#c2b0de',
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  }),

  // Floating Islands & Flora
  islandGrass: new THREE.MeshStandardMaterial({
    color: '#74c828',
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  }),
  islandGrassRim: new THREE.MeshStandardMaterial({
    color: '#5ba81f',
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  }),
  islandRockTop: new THREE.MeshStandardMaterial({
    color: '#7a8a9f',
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  }),
  islandRockMid: new THREE.MeshStandardMaterial({
    color: '#637388',
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  }),
  islandRockDeep: new THREE.MeshStandardMaterial({
    color: '#4c5b6f',
    roughness: 0.96,
    metalness: 0.04,
    flatShading: true,
  }),
  treeTrunk: new THREE.MeshStandardMaterial({
    color: '#342318',
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  }),
  canopyGold: new THREE.MeshStandardMaterial({
    color: '#df951e',
    roughness: 0.82,
    metalness: 0.03,
    flatShading: true,
  }),
  canopyAmber: new THREE.MeshStandardMaterial({
    color: '#c26f13',
    roughness: 0.85,
    metalness: 0.03,
    flatShading: true,
  }),
  canopyRust: new THREE.MeshStandardMaterial({
    color: '#a34f0c',
    roughness: 0.87,
    metalness: 0.03,
    flatShading: true,
  }),
  grassTuft: new THREE.MeshStandardMaterial({
    color: '#86d634',
    roughness: 0.84,
    metalness: 0.02,
    flatShading: true,
  }),

  // Sky-Bridge Masonry & Ancient Architecture
  stoneLight: new THREE.MeshStandardMaterial({
    color: '#dde6f2',
    roughness: 0.64,
    metalness: 0.08,
  }),
  stoneMid: new THREE.MeshStandardMaterial({
    color: '#9db1c9',
    roughness: 0.72,
    metalness: 0.1,
  }),
  stoneDark: new THREE.MeshStandardMaterial({
    color: '#5a6e8a',
    roughness: 0.78,
    metalness: 0.12,
  }),
  stoneDeep: new THREE.MeshStandardMaterial({
    color: '#2c3d54',
    roughness: 0.62,
    metalness: 0.22,
  }),
  ruinStone: new THREE.MeshStandardMaterial({
    color: '#b4c2d5',
    roughness: 0.82,
    metalness: 0.06,
    flatShading: true,
  }),

  // Track Surface & Luminous Cyan Tile Accents
  deckP1: new THREE.MeshStandardMaterial({
    color: '#1c344f',
    roughness: 0.56,
    metalness: 0.16,
  }),
  deckP2: new THREE.MeshStandardMaterial({
    color: '#22354c',
    roughness: 0.56,
    metalness: 0.16,
  }),
  deckTileInlay: new THREE.MeshStandardMaterial({
    color: '#315d80',
    roughness: 0.48,
    metalness: 0.18,
  }),
  cyanSeamBright: new THREE.MeshStandardMaterial({
    color: '#67e8f9',
    emissive: '#22d3ee',
    emissiveIntensity: 0.78,
    roughness: 0.25,
    metalness: 0.18,
  }),
  cyanSeamSoft: new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.45,
    roughness: 0.34,
    metalness: 0.15,
  }),
  laneDash: new THREE.MeshStandardMaterial({
    color: '#e0f2fe',
    emissive: '#bae6fd',
    emissiveIntensity: 0.18,
    roughness: 0.36,
  }),
  lane1Border: new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.2,
  }),
  lane2Border: new THREE.MeshStandardMaterial({
    color: '#fb923c',
    emissive: '#ea580c',
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.2,
  }),

  // Gates, Obstacles, Start & Finish Citadel
  gateLocked: new THREE.MeshStandardMaterial({
    color: '#f87171',
    emissive: '#dc2626',
    emissiveIntensity: 0.75,
    roughness: 0.26,
    metalness: 0.16,
  }),
  gateUnlocked: new THREE.MeshStandardMaterial({
    color: '#4ade80',
    emissive: '#16a34a',
    emissiveIntensity: 0.8,
    roughness: 0.26,
    metalness: 0.16,
  }),
  stagePipIdle: new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.52,
    metalness: 0.2,
  }),
  stagePipActive: new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.75,
    roughness: 0.28,
  }),
  finishGold: new THREE.MeshStandardMaterial({
    color: '#fde047',
    emissive: '#ca8a04',
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.35,
  }),
  finishCheckWhite: new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.45,
  }),
  finishCheckDark: new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.65,
  }),
  hurdleAmber: new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#d97706',
    emissiveIntensity: 0.36,
    roughness: 0.36,
    metalness: 0.15,
  }),
  hurdleBody: new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.55,
    metalness: 0.25,
  }),
  movingCrimson: new THREE.MeshStandardMaterial({
    color: '#fb7185',
    emissive: '#e11d48',
    emissiveIntensity: 0.42,
    roughness: 0.34,
    metalness: 0.2,
  }),
} as const;
