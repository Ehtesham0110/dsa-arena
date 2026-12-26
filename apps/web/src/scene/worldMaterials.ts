import * as THREE from 'three';

export const WORLD_COLORS = {
  skyTop: '#4c9ff2',
  skyMid: '#8fc5fa',
  skyHorizon: '#e4cdfb',
  fog: '#dfd1fa',
} as const;

export const WORLD_MATERIALS = {
  // Distance & Sky Atmosphere (3-tier sky, periwinkle-blue near ridges, pastel lavender far peaks)
  cloudBright: new THREE.MeshStandardMaterial({
    color: '#fcf8ff',
    roughness: 0.96,
    metalness: 0.0,
    emissive: '#eee3ff',
    emissiveIntensity: 0.16,
  }),
  cloudSoft: new THREE.MeshStandardMaterial({
    color: '#ebe0fa',
    roughness: 0.98,
    metalness: 0.0,
    emissive: '#d6c1f2',
    emissiveIntensity: 0.12,
  }),
  mountainNear: new THREE.MeshStandardMaterial({
    color: '#8ba4d8',
    roughness: 0.95,
    metalness: 0.0,
  }),
  mountainMid: new THREE.MeshStandardMaterial({
    color: '#af9ce0',
    roughness: 0.96,
    metalness: 0.0,
  }),
  mountainFar: new THREE.MeshStandardMaterial({
    color: '#d9c5f7',
    roughness: 0.98,
    metalness: 0.0,
  }),
  ruinMist: new THREE.MeshStandardMaterial({
    color: '#9e9fd1',
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  }),

  // Waterfalls & Spring Pools
  waterfallStream: new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.78,
  }),
  waterfallFoam: new THREE.MeshBasicMaterial({
    color: '#e0f2fe',
    transparent: true,
    opacity: 0.88,
  }),
  waterPool: new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.45,
    roughness: 0.18,
    metalness: 0.22,
  }),

  // Floating Islands, Boulders & Flora
  islandGrass: new THREE.MeshStandardMaterial({
    color: '#72c62a',
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  }),
  islandGrassRim: new THREE.MeshStandardMaterial({
    color: '#58a41d',
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  }),
  islandRockTop: new THREE.MeshStandardMaterial({
    color: '#7b8ba1',
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  }),
  islandRockMid: new THREE.MeshStandardMaterial({
    color: '#627389',
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  }),
  islandRockDeep: new THREE.MeshStandardMaterial({
    color: '#49586d',
    roughness: 0.96,
    metalness: 0.04,
    flatShading: true,
  }),
  rockBoulder: new THREE.MeshStandardMaterial({
    color: '#8898ae',
    roughness: 0.9,
    metalness: 0.06,
    flatShading: true,
  }),
  treeTrunk: new THREE.MeshStandardMaterial({
    color: '#352419',
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  }),
  canopyGold: new THREE.MeshStandardMaterial({
    color: '#e0961e',
    roughness: 0.82,
    metalness: 0.03,
    flatShading: true,
  }),
  canopyAmber: new THREE.MeshStandardMaterial({
    color: '#c46f14',
    roughness: 0.85,
    metalness: 0.03,
    flatShading: true,
  }),
  canopyRust: new THREE.MeshStandardMaterial({
    color: '#a34f0d',
    roughness: 0.87,
    metalness: 0.03,
    flatShading: true,
  }),
  shrubLush: new THREE.MeshStandardMaterial({
    color: '#60b822',
    roughness: 0.86,
    metalness: 0.02,
    flatShading: true,
  }),
  grassTuft: new THREE.MeshStandardMaterial({
    color: '#87d836',
    roughness: 0.84,
    metalness: 0.02,
    flatShading: true,
  }),

  // Sky-Bridge Masonry & Futuristic Metallic Architecture
  stoneLight: new THREE.MeshStandardMaterial({
    color: '#dde6f2',
    roughness: 0.62,
    metalness: 0.1,
  }),
  stoneMid: new THREE.MeshStandardMaterial({
    color: '#9bb0c9',
    roughness: 0.7,
    metalness: 0.14,
  }),
  stoneDark: new THREE.MeshStandardMaterial({
    color: '#576c88',
    roughness: 0.76,
    metalness: 0.16,
  }),
  stoneDeep: new THREE.MeshStandardMaterial({
    color: '#2a3b52',
    roughness: 0.56,
    metalness: 0.28,
  }),
  metalTrim: new THREE.MeshStandardMaterial({
    color: '#64748b',
    roughness: 0.34,
    metalness: 0.65,
  }),
  metalBright: new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.28,
    metalness: 0.72,
  }),
  ruinStone: new THREE.MeshStandardMaterial({
    color: '#b5c3d6',
    roughness: 0.8,
    metalness: 0.08,
    flatShading: true,
  }),

  // Track Surface & Luminous Cyan Tile Accents
  deckP1: new THREE.MeshStandardMaterial({
    color: '#1a334e',
    roughness: 0.54,
    metalness: 0.18,
  }),
  deckP2: new THREE.MeshStandardMaterial({
    color: '#20344b',
    roughness: 0.54,
    metalness: 0.18,
  }),
  deckTileInlay: new THREE.MeshStandardMaterial({
    color: '#305c80',
    roughness: 0.46,
    metalness: 0.2,
  }),
  cyanSeamBright: new THREE.MeshStandardMaterial({
    color: '#67e8f9',
    emissive: '#22d3ee',
    emissiveIntensity: 0.82,
    roughness: 0.24,
    metalness: 0.2,
  }),
  cyanSeamSoft: new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.45,
    roughness: 0.32,
    metalness: 0.18,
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
    emissiveIntensity: 0.52,
    roughness: 0.26,
    metalness: 0.45,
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
