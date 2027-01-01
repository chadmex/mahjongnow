import * as THREE from 'three';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';

export const TILE_W = 0.42;
export const TILE_H = 0.25; // total thickness when laid flat
export const TILE_D = 0.56;

export const STAND_W = 0.43;
export const STAND_H = 0.58;
export const STAND_D = 0.26;

function createRoundedRectShape(w: number, h: number, radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/**
 * Creates a rounded beveled 3D slab lying flat in the XZ plane with height along +Y (from y=0 to y=height).
 */
function createBeveledFlatSlab(
  width: number,
  depth: number,
  height: number,
  cornerRadius: number,
  bevelSize: number,
  curveSegments: number,
  bevelSegments = 2,
): THREE.BufferGeometry {
  const innerW = Math.max(0.05, width - bevelSize * 2);
  const innerD = Math.max(0.05, depth - bevelSize * 2);
  const extrudeDepth = Math.max(0.01, height - bevelSize * 2);

  const shape = createRoundedRectShape(innerW, innerD, cornerRadius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelSegments,
    steps: 1,
    bevelSize,
    bevelThickness: bevelSize,
    curveSegments,
  });

  // ExtrudeGeometry extrudes along +Z; rotate -90° around X so thickness goes along +Y
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    // Shift so bottom rests exactly at y = 0
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Ultra-fast 12-triangle flat box slab (10.3x fewer tris than ExtrudeGeometry) for Potato tier! */
function createBoxFlatSlab(width: number, depth: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, depth);
  geo.translate(0, height / 2, 0);
  return geo;
}

/**
 * Creates a rounded beveled 3D standing slab (width X, height Y centered at 0, thickness Z from 0..thickness).
 */
function createBeveledStandingSlab(
  width: number,
  height: number,
  thickness: number,
  cornerRadius: number,
  bevelSize: number,
  curveSegments: number,
  bevelSegments = 2,
): THREE.BufferGeometry {
  const innerW = Math.max(0.05, width - bevelSize * 2);
  const innerH = Math.max(0.05, height - bevelSize * 2);
  const extrudeDepth = Math.max(0.01, thickness - bevelSize * 2);

  const shape = createRoundedRectShape(innerW, innerH, cornerRadius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelSegments,
    steps: 1,
    bevelSize,
    bevelThickness: bevelSize,
    curveSegments,
  });

  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const cx = (geo.boundingBox.min.x + geo.boundingBox.max.x) / 2;
    const cy = (geo.boundingBox.min.y + geo.boundingBox.max.y) / 2;
    geo.translate(-cx, -cy, -geo.boundingBox.min.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Ultra-fast 12-triangle standing box slab for Potato tier! */
function createBoxStandingSlab(width: number, height: number, thickness: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, thickness);
  geo.translate(0, 0, thickness / 2);
  return geo;
}

export interface SharedTileGeometries {
  flatIvory: THREE.BufferGeometry;
  flatBack: THREE.BufferGeometry;
  flatFacePlate: THREE.PlaneGeometry;
  standIvory: THREE.BufferGeometry;
  standBack: THREE.BufferGeometry;
  standFacePlate: THREE.PlaneGeometry;
  playerStandIvory: THREE.BufferGeometry;
  playerStandBack: THREE.BufferGeometry;
  playerStandFacePlate: THREE.PlaneGeometry;
}

const cachedByTier = new Map<ResolvedGraphicsTier, SharedTileGeometries>();

export function getSharedTileGeometries(tier: ResolvedGraphicsTier = 'balanced'): SharedTileGeometries {
  const existing = cachedByTier.get(tier);
  if (existing) return existing;

  const flatIvoryH = TILE_H * 0.62;
  const flatBackH = TILE_H * 0.42;

  const standIvoryT = STAND_D * 0.58;
  const standBackT = STAND_D * 0.46;

  // Slightly larger sculpted tiles for YOUR own standing 3D POV hand on the bottom rail!
  const pW = 0.5;
  const pH = 0.68;
  const pIvoryT = 0.17;
  const pBackT = 0.12;

  const flatFacePlate = new THREE.PlaneGeometry(TILE_W * 0.88, TILE_D * 0.89);
  flatFacePlate.rotateX(-Math.PI / 2);

  const standFacePlate = new THREE.PlaneGeometry(STAND_W * 0.88, STAND_H * 0.89);
  const playerStandFacePlate = new THREE.PlaneGeometry(pW * 0.88, pH * 0.89);

  let geos: SharedTileGeometries;
  if (tier === 'potato') {
    geos = {
      flatIvory: createBoxFlatSlab(TILE_W * 0.98, TILE_D * 0.98, flatIvoryH),
      flatBack: createBoxFlatSlab(TILE_W * 0.98, TILE_D * 0.98, flatBackH),
      flatFacePlate,
      standIvory: createBoxStandingSlab(STAND_W * 0.98, STAND_H * 0.98, standIvoryT),
      standBack: createBoxStandingSlab(STAND_W * 0.98, STAND_H * 0.98, standBackT),
      standFacePlate,
      playerStandIvory: createBoxStandingSlab(pW * 0.98, pH * 0.98, pIvoryT),
      playerStandBack: createBoxStandingSlab(pW * 0.98, pH * 0.98, pBackT),
      playerStandFacePlate,
    };
  } else {
    const curveSegments = tier === 'high' ? 3 : 2;
    const bevelSegments = tier === 'high' ? 3 : 2;
    geos = {
      flatIvory: createBeveledFlatSlab(TILE_W, TILE_D, flatIvoryH, 0.045, 0.018, curveSegments, bevelSegments),
      flatBack: createBeveledFlatSlab(TILE_W, TILE_D, flatBackH, 0.045, 0.018, curveSegments, bevelSegments),
      flatFacePlate,
      standIvory: createBeveledStandingSlab(STAND_W, STAND_H, standIvoryT, 0.048, 0.018, curveSegments, bevelSegments),
      standBack: createBeveledStandingSlab(STAND_W, STAND_H, standBackT, 0.048, 0.018, curveSegments, bevelSegments),
      standFacePlate,
      playerStandIvory: createBeveledStandingSlab(pW, pH, pIvoryT, 0.055, 0.02, curveSegments, bevelSegments),
      playerStandBack: createBeveledStandingSlab(pW, pH, pBackT, 0.055, 0.02, curveSegments, bevelSegments),
      playerStandFacePlate,
    };
  }

  cachedByTier.set(tier, geos);
  return geos;
}
