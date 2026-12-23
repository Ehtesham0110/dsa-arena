import * as THREE from 'three';

export const LOBBY_COLORS = {
  // Reference 1: Bold Kirka-inspired royal cobalt game-menu backdrop
  bg: '#163f99',
  fog: '#1b49ad',
  floor: '#12337d',
  podiumDark: '#0d2254',
  podiumMid: '#18367a',
  podiumTop: '#21479c',
  gold: '#facc15',
  skyAccent: '#38bdf8',
  coralAccent: '#f97316',
  // Reference 2: Scenic low-poly alpine dusk environment for Garage
  garageBg: '#7a87b8',
  garageFog: '#9aa5cd',
} as const;

function std(
  color: string,
  roughness = 0.58,
  metalness = 0.16,
  flatShading = false,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading,
  });
}

function flat(color: string, roughness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.04,
    flatShading: true,
  });
}

export const LOBBY_MATERIALS = {
  // Lobby Studio Stage Materials
  lobbyFloor: new THREE.MeshStandardMaterial({
    color: LOBBY_COLORS.floor,
    roughness: 0.88,
    metalness: 0.06,
  }),
  lobbyBackdropRing: new THREE.MeshBasicMaterial({
    color: '#2558c7',
    transparent: true,
    opacity: 0.42,
  }),
  podiumDark: std(LOBBY_COLORS.podiumDark, 0.52, 0.28),
  podiumMid: std(LOBBY_COLORS.podiumMid, 0.46, 0.24),
  podiumTop: std(LOBBY_COLORS.podiumTop, 0.44, 0.22),
  podiumGold: std(LOBBY_COLORS.gold, 0.32, 0.45),
  podiumSky: std(LOBBY_COLORS.skyAccent, 0.36, 0.25),
  podiumCoral: std(LOBBY_COLORS.coralAccent, 0.36, 0.25),
  distantTrack: std('#143580', 0.78, 0.1),

  // Garage Scenic Low-Poly Materials (Reference 2)
  snowGround: flat('#dce6f7', 0.9),
  snowShadow: flat('#c3d1ea', 0.92),
  mountainRock: flat('#627091', 0.86),
  mountainDark: flat('#4c5978', 0.88),
  mountainCap: flat('#f1f5ff', 0.86),
  pineTrunk: flat('#5c4033', 0.9),
  pineGreen: flat('#227464', 0.82),
  pineSnow: flat('#e6effc', 0.88),
  tentCanvas: flat('#bfa17c', 0.85),
  tentInterior: flat('#261e1b', 0.95),
  tentTrim: flat('#856444', 0.86),
  gearPack: flat('#0f5ea8', 0.72),
  skiBoard: flat('#e11d48', 0.42),
  skiGold: flat('#facc15', 0.38),
  crateWood: flat('#8b623f', 0.84),
  alpineFlower: flat('#6d4aff', 0.75),
  campfireGlow: new THREE.MeshStandardMaterial({
    color: '#fb923c',
    emissive: '#f97316',
    emissiveIntensity: 0.75,
    roughness: 0.4,
    flatShading: true,
  }),
  duskHorizon: new THREE.MeshBasicMaterial({
    color: '#b8b6d9',
    transparent: true,
    opacity: 0.35,
  }),
} as const;
