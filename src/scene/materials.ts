import * as THREE from 'three';

export const SCENE_COLORS = {
  sky: '#7dd3fc',
  fog: '#bae6fd',
  grass: '#4ade80',
  grassDark: '#22c55e',
  trackBase: '#334155',
  laneSurface: '#1e293b',
  lane1Accent: '#3b82f6',
  lane1Light: '#93c5fd',
  lane2Accent: '#f97316',
  lane2Light: '#fdba74',
  dividerBody: '#64748b',
  dividerStripe: '#f8fafc',
  startLine: '#f8fafc',
  gatePillar: '#e2e8f0',
  gateTrim: '#334155',
  gateLocked: '#ef4444',
  gateUnlocked: '#22c55e',
  finishArch: '#eab308',
  skin: '#fde68a',
  visor: '#0f172a',
  trunk: '#92400e',
  foliageA: '#16a34a',
  foliageB: '#15803d',
  cloud: '#f8fafc',
} as const;

function std(color: string, roughness = 0.78, metalness = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/**
 * Shared material instances reused across arena geometry, avatars, and instanced props
 * to minimize GPU shader compilations and material state switches.
 */
export const SHARED_MATERIALS = {
  grass: std(SCENE_COLORS.grass, 0.92, 0),
  trackBase: std(SCENE_COLORS.trackBase, 0.85, 0.05),
  laneSurface: std(SCENE_COLORS.laneSurface, 0.8, 0.08),
  lane1Accent: std(SCENE_COLORS.lane1Accent, 0.65, 0.1),
  lane1Light: std(SCENE_COLORS.lane1Light, 0.5, 0.1),
  lane2Accent: std(SCENE_COLORS.lane2Accent, 0.65, 0.1),
  lane2Light: std(SCENE_COLORS.lane2Light, 0.5, 0.1),
  dividerBody: std(SCENE_COLORS.dividerBody, 0.75, 0.05),
  dividerStripe: std(SCENE_COLORS.dividerStripe, 0.6, 0.05),
  startLine: std(SCENE_COLORS.startLine, 0.55, 0.05),
  gatePillar: std(SCENE_COLORS.gatePillar, 0.6, 0.1),
  gateTrim: std(SCENE_COLORS.gateTrim, 0.7, 0.1),
  gateLocked: new THREE.MeshStandardMaterial({
    color: SCENE_COLORS.gateLocked,
    emissive: '#991b1b',
    emissiveIntensity: 0.45,
    roughness: 0.4,
    metalness: 0.1,
  }),
  gateUnlocked: new THREE.MeshStandardMaterial({
    color: SCENE_COLORS.gateUnlocked,
    emissive: '#166534',
    emissiveIntensity: 0.4,
    roughness: 0.4,
    metalness: 0.1,
  }),
  finishWhite: std('#f8fafc', 0.55, 0.05),
  finishDark: std('#0f172a', 0.65, 0.05),
  finishArch: std(SCENE_COLORS.finishArch, 0.45, 0.15),
  skin: std(SCENE_COLORS.skin, 0.75, 0),
  visor: std(SCENE_COLORS.visor, 0.35, 0.2),
  p1Body: std('#2563eb', 0.55, 0.1),
  p1Pants: std('#1e3a8a', 0.75, 0.05),
  p2Body: std('#ea580c', 0.55, 0.1),
  p2Pants: std('#7c2d12', 0.75, 0.05),
  trunk: std(SCENE_COLORS.trunk, 0.9, 0),
  foliageA: std(SCENE_COLORS.foliageA, 0.85, 0),
  foliageB: std(SCENE_COLORS.foliageB, 0.85, 0),
  cloud: new THREE.MeshBasicMaterial({ color: SCENE_COLORS.cloud }),
  hurdleBar: new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#78350f',
    emissiveIntensity: 0.22,
    roughness: 0.45,
    metalness: 0.1,
  }),
  hurdlePost: std('#cbd5e1', 0.6, 0.1),
  movingBarrier: new THREE.MeshStandardMaterial({
    color: '#e11d48',
    emissive: '#881337',
    emissiveIntensity: 0.35,
    roughness: 0.42,
    metalness: 0.15,
  }),
  movingTrackRail: std('#475569', 0.8, 0.05),
  landingRing: new THREE.MeshBasicMaterial({
    color: '#e0f2fe',
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  }),
  hitRing: new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  }),
  shadowDisc: new THREE.MeshBasicMaterial({
    color: '#0f172a',
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  }),
} as const;
