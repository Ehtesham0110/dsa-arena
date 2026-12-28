import * as THREE from 'three';
import { evaluateCourseFrame } from '@dsa-arena/shared';
import type { TrackConfig } from '@dsa-arena/shared';

export interface CurvedRibbonSpan {
  readonly startZ: number;
  readonly endZ: number;
  readonly leftOffset: number;
  readonly rightOffset: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly stepMeters?: number;
}

/**
 * Extrudes and merges multiple track-following rectangular ribbon spans along `track.curve`
 * into a single lightweight indexed BufferGeometry for minimal draw calls on integrated GPUs.
 */
export function buildMergedCurvedRibbonGeometry(
  track: TrackConfig,
  spans: readonly CurvedRibbonSpan[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  const pushVertex = (x: number, y: number, z: number) => {
    positions.push(x, y, z);
  };

  const pushQuad = (a: number, b: number, c: number, d: number) => {
    indices.push(a, b, c, a, c, d);
  };

  for (const span of spans) {
    const length = span.startZ - span.endZ;
    if (length <= 0.02 || span.rightOffset <= span.leftOffset || span.topY <= span.bottomY) {
      continue;
    }

    const stepMeters = span.stepMeters ?? (track.curve ? 2.2 : length);
    const sliceCount = Math.max(1, Math.ceil(length / stepMeters));

    const rings: Array<{
      readonly tl: number;
      readonly tr: number;
      readonly br: number;
      readonly bl: number;
    }> = [];

    for (let i = 0; i <= sliceCount; i += 1) {
      const z = span.startZ - (length * i) / sliceCount;
      const frameL = evaluateCourseFrame(track, z, span.leftOffset, 0);
      const frameR = evaluateCourseFrame(track, z, span.rightOffset, 0);
      const yTop = frameL.centerPosition.y + span.topY;
      const yBot = frameL.centerPosition.y + span.bottomY;

      const tl = vertexOffset++;
      pushVertex(frameL.worldPosition.x, yTop, frameL.worldPosition.z);
      const tr = vertexOffset++;
      pushVertex(frameR.worldPosition.x, yTop, frameR.worldPosition.z);
      const br = vertexOffset++;
      pushVertex(frameR.worldPosition.x, yBot, frameR.worldPosition.z);
      const bl = vertexOffset++;
      pushVertex(frameL.worldPosition.x, yBot, frameL.worldPosition.z);

      rings.push({ tl, tr, br, bl });
    }

    // Start cap (facing +Z / backward toward start)
    const first = rings[0];
    pushQuad(first.tr, first.tl, first.bl, first.br);

    // Longitudinal tunnel segments along -Z
    for (let i = 0; i < rings.length - 1; i += 1) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      // Top (+Y)
      pushQuad(r0.tl, r0.tr, r1.tr, r1.tl);
      // Bottom (-Y)
      pushQuad(r0.br, r0.bl, r1.bl, r1.br);
      // Right (+right)
      pushQuad(r0.tr, r0.br, r1.br, r1.tr);
      // Left (-right)
      pushQuad(r0.bl, r0.tl, r1.tl, r1.bl);
    }

    // End cap (facing -Z / forward toward finish)
    const last = rings[rings.length - 1];
    pushQuad(last.tl, last.tr, last.br, last.bl);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
