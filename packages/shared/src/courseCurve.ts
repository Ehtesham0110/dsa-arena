import type {
  CourseCurveData,
  CourseCurveSample,
  CourseProfile,
  CourseWorldFrame,
  TrackConfig,
  Vec3,
} from './types';

interface CurveWaypoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const FULL_COURSE_TEMPLATE_WAYPOINTS: readonly CurveWaypoint[] = [
  // Launch straightaway (clean start alignment before first right sweep)
  { x: 0, y: 0, z: 24 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: -18 },
  // Section 0: Dawn Overlook (smooth right curve then sweeping left curve)
  { x: 16, y: 1.0, z: -68 },
  { x: -16, y: 2.8, z: -124 },
  // Section 1: Emerald Archipelago (wide scenic bend right across islands)
  { x: -14, y: 3.9, z: -168 },
  { x: 22, y: 5.4, z: -222 },
  { x: 18, y: 6.5, z: -260 },
  // Section 2: Skybridge Ascent (long climbing left sweep overlooking the chasm)
  { x: -12, y: 8.2, z: -312 },
  { x: -26, y: 9.8, z: -362 },
  // Section 3: Whispering Narrows (broad sweeping curve back right)
  { x: -6, y: 9.0, z: -412 },
  { x: 24, y: 7.8, z: -466 },
  // Section 4: Serpent S-Bends (flowing S-turn dip & climb)
  { x: 8, y: 6.5, z: -514 },
  { x: -20, y: 7.9, z: -562 },
  { x: 8, y: 9.8, z: -604 },
  // Section 5: Celestial Ascent -> Grand Finish Citadel (smooth approach straight into portal)
  { x: 12, y: 11.4, z: -640 },
  { x: 2, y: 12.6, z: -668 },
  { x: 0, y: 13.0, z: -688 },
  { x: 0, y: 13.0, z: -726 },
];

function catmullRomValue(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleRawPolyline(
  waypoints: readonly CurveWaypoint[],
  tNorm: number,
): CurveWaypoint {
  const spanCount = waypoints.length - 1;
  const scaled = Math.max(0, Math.min(spanCount - 1e-9, tNorm * spanCount));
  const segIdx = Math.floor(scaled);
  const localT = scaled - segIdx;

  const p0 = waypoints[Math.max(0, segIdx - 1)];
  const p1 = waypoints[segIdx];
  const p2 = waypoints[Math.min(waypoints.length - 1, segIdx + 1)];
  const p3 = waypoints[Math.min(waypoints.length - 1, segIdx + 2)];

  return {
    x: catmullRomValue(p0.x, p1.x, p2.x, p3.x, localT),
    y: catmullRomValue(p0.y, p1.y, p2.y, p3.y, localT),
    z: catmullRomValue(p0.z, p1.z, p2.z, p3.z, localT),
  };
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function normalizeHoriz(dx: number, dz: number): { readonly x: number; readonly z: number } {
  const len = Math.hypot(dx, dz);
  if (len <= 1e-8) {
    return { x: 0, z: -1 };
  }
  return { x: dx / len, z: dz / len };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Generates an exact-arc-length parameterized 3D centerline curve LUT for `'full'` courses.
 * Returns `null` for `'compact'` courses so compact mode remains bit-for-bit straight along -Z.
 */
export function buildCourseCurve(
  startZ: number,
  finishZ: number,
  courseProfile: CourseProfile,
  _seed = 0,
): CourseCurveData | null {
  if (courseProfile !== 'full') {
    return null;
  }

  const courseMeters = Math.max(40, startZ - finishZ);
  const templateZeroIdx = 1; // waypoint index anchored at startZ = 0
  const templateStartPos = FULL_COURSE_TEMPLATE_WAYPOINTS[templateZeroIdx];
  const scaleFactor = courseMeters / 685;

  // Scale template waypoints cleanly when custom segmentLength overrides are used
  const waypoints = FULL_COURSE_TEMPLATE_WAYPOINTS.map((wp, idx) => {
    if (idx <= 1) {
      return {
        x: wp.x,
        y: wp.y,
        z: idx === 0 ? 22 : 0,
      };
    }
    return {
      x: wp.x * scaleFactor,
      y: wp.y * Math.max(0.55, Math.min(1.15, scaleFactor)),
      z: wp.z * scaleFactor,
    };
  });

  // 1. Sample raw curve densely and compute cumulative arc length anchored so arcS = 0 at start point (x=0, y=0, z=0)
  const denseSteps = 2200;
  const rawPts: CurveWaypoint[] = [];
  const cumLen: number[] = [0];

  let closestStartIdx = 0;
  let closestStartDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i <= denseSteps; i += 1) {
    const pt = sampleRawPolyline(waypoints, i / denseSteps);
    rawPts.push(pt);
    if (i > 0) {
      const prev = rawPts[i - 1];
      const segDist = Math.hypot(pt.x - prev.x, pt.y - prev.y, pt.z - prev.z);
      cumLen.push(cumLen[i - 1] + segDist);
    }
    const d0 = Math.hypot(
      pt.x - templateStartPos.x,
      pt.y - templateStartPos.y,
      pt.z - 0,
    );
    if (d0 < closestStartDist) {
      closestStartDist = d0;
      closestStartIdx = i;
    }
  }

  const startOffsetLen = cumLen[closestStartIdx];
  const minArcS = -startOffsetLen; // ~ -18m behind start line
  const maxArcS = cumLen[denseSteps] - startOffsetLen;

  // 2. Resample uniformly every `stepMeters` relative to startOffsetLen (`s = -arcZ`)
  const stepMeters = 2.0;
  const firstStep = Math.ceil(minArcS / stepMeters) * stepMeters;
  const lastStep = Math.floor(maxArcS / stepMeters) * stepMeters;
  const samples: CourseCurveSample[] = [];

  let cursor = 0;
  for (let arcS = firstStep; arcS <= lastStep + 1e-6; arcS += stepMeters) {
    const targetLen = arcS + startOffsetLen;
    while (cursor < cumLen.length - 2 && cumLen[cursor + 1] < targetLen) {
      cursor += 1;
    }
    const l0 = cumLen[cursor];
    const l1 = cumLen[cursor + 1];
    const span = Math.max(1e-8, l1 - l0);
    const alpha = Math.max(0, Math.min(1, (targetLen - l0) / span));
    const a = rawPts[cursor];
    const b = rawPts[cursor + 1];
    samples.push({
      arcS: round3(arcS),
      x: round3(lerpNum(a.x, b.x, alpha)),
      y: round3(lerpNum(a.y, b.y, alpha)),
      z: round3(lerpNum(a.z, b.z, alpha)),
    });
  }

  return {
    stepMeters,
    minArcS: samples[0]?.arcS ?? 0,
    maxArcS: samples[samples.length - 1]?.arcS ?? courseMeters,
    samples,
  };
}

function interpolateCurveSample(
  curve: CourseCurveData,
  arcS: number,
): { readonly pos: Vec3; readonly tangent: Vec3 } {
  const { samples, minArcS, maxArcS, stepMeters } = curve;
  if (samples.length === 0) {
    return { pos: { x: 0, y: 0, z: -arcS }, tangent: { x: 0, y: 0, z: -1 } };
  }
  if (samples.length === 1) {
    return {
      pos: { x: samples[0].x, y: samples[0].y, z: samples[0].z - (arcS - samples[0].arcS) },
      tangent: { x: 0, y: 0, z: -1 },
    };
  }

  const evalClamped = (s: number): Vec3 => {
    if (s <= minArcS) {
      const p0 = samples[0];
      const p1 = samples[1];
      const d = Math.max(1e-6, p1.arcS - p0.arcS);
      const tx = (p1.x - p0.x) / d;
      const ty = (p1.y - p0.y) / d;
      const tz = (p1.z - p0.z) / d;
      const ext = s - minArcS;
      return { x: p0.x + tx * ext, y: p0.y + ty * ext, z: p0.z + tz * ext };
    }
    if (s >= maxArcS) {
      const p0 = samples[samples.length - 2];
      const p1 = samples[samples.length - 1];
      const d = Math.max(1e-6, p1.arcS - p0.arcS);
      const tx = (p1.x - p0.x) / d;
      const ty = (p1.y - p0.y) / d;
      const tz = (p1.z - p0.z) / d;
      const ext = s - maxArcS;
      return { x: p1.x + tx * ext, y: p1.y + ty * ext, z: p1.z + tz * ext };
    }
    const fIdx = (s - minArcS) / stepMeters;
    const i0 = Math.max(0, Math.min(samples.length - 2, Math.floor(fIdx)));
    const p0 = samples[i0];
    const p1 = samples[i0 + 1];
    const alpha = Math.max(0, Math.min(1, fIdx - i0));
    return {
      x: lerpNum(p0.x, p1.x, alpha),
      y: lerpNum(p0.y, p1.y, alpha),
      z: lerpNum(p0.z, p1.z, alpha),
    };
  };

  const pos = evalClamped(arcS);
  const delta = 0.5;
  const ahead = evalClamped(arcS + delta);
  const behind = evalClamped(arcS - delta);
  const tx = ahead.x - behind.x;
  const ty = ahead.y - behind.y;
  const tz = ahead.z - behind.z;
  const mag = Math.hypot(tx, ty, tz);
  const tangent: Vec3 =
    mag > 1e-8 ? { x: tx / mag, y: ty / mag, z: tz / mag } : { x: 0, y: 0, z: -1 };

  return { pos, tangent };
}

/**
 * Maps curvilinear track-space coordinates `(arcZ, lateralX, deckOffsetY)` onto
 * exact 3D world space `(worldPosition, headingRadians, forward, right)`.
 * Straight compact tracks map trivially with zero curvature overhead.
 */
export function evaluateCourseFrame(
  track: Pick<TrackConfig, 'curve'>,
  arcZ: number,
  lateralX = 0,
  deckOffsetY = 0,
): CourseWorldFrame {
  const curve = track.curve;
  if (!curve || curve.samples.length < 2) {
    const center: Vec3 = { x: 0, y: 0, z: arcZ };
    return {
      centerPosition: center,
      worldPosition: { x: lateralX, y: deckOffsetY, z: arcZ },
      forward: { x: 0, y: 0, z: -1 },
      right: { x: 1, y: 0, z: 0 },
      tangent3D: { x: 0, y: 0, z: -1 },
      headingRadians: 0,
      pitchRadians: 0,
    };
  }

  const arcS = -arcZ;
  const { pos, tangent } = interpolateCurveSample(curve, arcS);
  const horiz = normalizeHoriz(tangent.x, tangent.z);
  const right: Vec3 = { x: -horiz.z, y: 0, z: horiz.x };
  const headingRadians = Math.atan2(-horiz.x, -horiz.z);
  const horizMag = Math.hypot(tangent.x, tangent.z);
  const pitchRadians = Math.atan2(tangent.y, Math.max(1e-6, horizMag));

  return {
    centerPosition: pos,
    worldPosition: {
      x: pos.x + right.x * lateralX,
      y: pos.y + deckOffsetY,
      z: pos.z + right.z * lateralX,
    },
    forward: { x: horiz.x, y: 0, z: horiz.z },
    right,
    tangent3D: tangent,
    headingRadians,
    pitchRadians,
  };
}
