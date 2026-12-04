import * as THREE from 'three';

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
): THREE.BufferGeometry {
  const innerW = Math.max(0.05, width - bevelSize * 2);
  const innerD = Math.max(0.05, depth - bevelSize * 2);
  const extrudeDepth = Math.max(0.01, height - bevelSize * 2);

  const shape = createRoundedRectShape(innerW, innerD, cornerRadius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize,
    bevelThickness: bevelSize,
    curveSegments: 6,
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

/**
 * Creates a rounded beveled 3D standing slab (width X, height Y centered at 0, thickness Z from 0..thickness).
 */
function createBeveledStandingSlab(
  width: number,
  height: number,
  thickness: number,
  cornerRadius: number,
  bevelSize: number,
): THREE.BufferGeometry {
  const innerW = Math.max(0.05, width - bevelSize * 2);
  const innerH = Math.max(0.05, height - bevelSize * 2);
  const extrudeDepth = Math.max(0.01, thickness - bevelSize * 2);

  const shape = createRoundedRectShape(innerW, innerH, cornerRadius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize,
    bevelThickness: bevelSize,
    curveSegments: 6,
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

let cachedGeos: SharedTileGeometries | null = null;

export function getSharedTileGeometries(): SharedTileGeometries {
  if (cachedGeos) return cachedGeos;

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

  cachedGeos = {
    flatIvory: createBeveledFlatSlab(TILE_W, TILE_D, flatIvoryH, 0.045, 0.018),
    flatBack: createBeveledFlatSlab(TILE_W, TILE_D, flatBackH, 0.045, 0.018),
    flatFacePlate,
    standIvory: createBeveledStandingSlab(STAND_W, STAND_H, standIvoryT, 0.048, 0.018),
    standBack: createBeveledStandingSlab(STAND_W, STAND_H, standBackT, 0.048, 0.018),
    standFacePlate,
    playerStandIvory: createBeveledStandingSlab(pW, pH, pIvoryT, 0.055, 0.02),
    playerStandBack: createBeveledStandingSlab(pW, pH, pBackT, 0.055, 0.02),
    playerStandFacePlate,
  };

  return cachedGeos;
}
