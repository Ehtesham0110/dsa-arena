import * as THREE from 'three';

export const LOBBY_COLORS = {
  bg: '#050a18',
  fog: '#071026',
  floor: '#091124',
  metalDark: '#0f1b33',
  metalMid: '#1e293b',
  metalTrim: '#334155',
  cyan: '#22d3ee',
  cyanDeep: '#0891b2',
  orange: '#f97316',
  orangeDeep: '#9a3412',
  horizonSky: '#0b1c3d',
} as const;

function std(
  color: string,
  roughness = 0.5,
  metalness = 0.55,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function emissive(
  color: string,
  emissiveColor: string,
  intensity = 0.9,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: emissiveColor,
    emissiveIntensity: intensity,
    roughness: 0.3,
    metalness: 0.2,
  });
}

export const LOBBY_MATERIALS = {
  floor: std(LOBBY_COLORS.floor, 0.72, 0.38),
  floorPlate: std('#0d1830', 0.6, 0.45),
  floorSeam: std('#152647', 0.5, 0.55),
  metalDark: std(LOBBY_COLORS.metalDark, 0.44, 0.68),
  metalMid: std(LOBBY_COLORS.metalMid, 0.38, 0.68),
  metalTrim: std(LOBBY_COLORS.metalTrim, 0.34, 0.72),
  cyanGlow: emissive('#67e8f9', '#06b6d4', 1.1),
  cyanSubtle: emissive('#0e7490', '#0891b2', 0.55),
  cyanSoft: new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    transparent: true,
    opacity: 0.24,
  }),
  orangeGlow: emissive('#fdba74', '#ea580c', 0.95),
  horizonGlow: new THREE.MeshBasicMaterial({
    color: '#0b2247',
  }),
  horizonDistantDeck: std('#081733', 0.8, 0.3),
  windowGlass: new THREE.MeshBasicMaterial({
    color: '#0f284d',
    transparent: true,
    opacity: 0.18,
  }),
  platformRing: new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    transparent: true,
    opacity: 0.6,
  }),
  holoBeamCyan: new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  }),
  holoBeamOrange: new THREE.MeshBasicMaterial({
    color: '#f97316',
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  }),
} as const;

const HOLO_SCREEN_CACHE = new Map<string, THREE.MeshBasicMaterial>();

export function getHoloScreenMaterial(
  kind: 'TELEMETRY' | 'ARENA_FEED',
): THREE.MeshBasicMaterial {
  const cached = HOLO_SCREEN_CACHE.get(kind);
  if (cached) {
    return cached;
  }

  if (typeof document === 'undefined') {
    const fallback = new THREE.MeshBasicMaterial({
      color: '#0ea5e9',
      transparent: true,
      opacity: 0.45,
    });
    HOLO_SCREEN_CACHE.set(kind, fallback);
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(7, 20, 44, 0.88)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = kind === 'TELEMETRY' ? '#22d3ee' : '#f97316';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    ctx.fillStyle = kind === 'TELEMETRY' ? '#67e8f9' : '#fdba74';
    ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(
      kind === 'TELEMETRY' ? 'SYS // ARENA TELEMETRY' : 'SECTOR // 5-GATE CIRCUIT',
      28,
      48,
    );

    // Subtle holographic bar & track graphics
    ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
    for (let i = 0; i < 5; i += 1) {
      const barH = 38 + ((i * 27) % 80);
      ctx.fillRect(36 + i * 48, 196 - barH, 28, barH);
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(290, 170);
    ctx.lineTo(335, 130);
    ctx.lineTo(385, 145);
    ctx.lineTo(435, 92);
    ctx.lineTo(476, 106);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 18px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(
      kind === 'TELEMETRY' ? 'SYNC: READY · LATENCY: LOCAL' : 'GATES: 05 · HAZARDS: ACTIVE',
      28,
      230,
    );
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.88,
  });
  HOLO_SCREEN_CACHE.set(kind, mat);
  return mat;
}
