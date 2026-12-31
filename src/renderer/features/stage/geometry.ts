export const COVER_WIDTH = 1600;
export const COVER_HEIGHT = 1000;
export const TILE_BLOCKS = 512;
export const MIN_SCALE = 1 / 16;
export const MAX_SCALE = 16;
const MIN_LEVEL = -4;

export interface Camera {
  x: number;
  z: number;
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

export const coverFactor = ({ width, height }: Size): number =>
  Math.max(width / COVER_WIDTH, height / COVER_HEIGHT);

export const cameraFromCover = (framing: Camera, size: Size): Camera => ({
  ...framing,
  scale: framing.scale * coverFactor(size),
});

export const coverFromCamera = (camera: Camera, size: Size): Camera => ({
  x: Math.round(camera.x),
  z: Math.round(camera.z),
  scale: Math.min(64, Math.max(0.05, camera.scale / coverFactor(size))),
});

export const toScreen = (
  camera: Camera,
  size: Size,
  x: number,
  z: number,
): { left: number; top: number } => ({
  left: size.width / 2 + (x - camera.x) * camera.scale,
  top: size.height / 2 + (z - camera.z) * camera.scale,
});

export const toWorld = (
  camera: Camera,
  size: Size,
  left: number,
  top: number,
): { x: number; z: number } => ({
  x: camera.x + (left - size.width / 2) / camera.scale,
  z: camera.z + (top - size.height / 2) / camera.scale,
});

export const zoomAt = (
  camera: Camera,
  size: Size,
  left: number,
  top: number,
  factor: number,
): Camera => {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, camera.scale * factor));
  const anchor = toWorld(camera, size, left, top);
  return {
    scale,
    x: anchor.x - (left - size.width / 2) / scale,
    z: anchor.z - (top - size.height / 2) / scale,
  };
};

export type Move = (camera: Camera, size: Size) => Camera;

export interface Point {
  x: number;
  y: number;
}

export const dragged =
  (from: Point, to: Point): Move =>
  camera => ({
    ...camera,
    x: camera.x - (to.x - from.x) / camera.scale,
    z: camera.z - (to.y - from.y) / camera.scale,
  });

export const wheeled =
  (deltaY: number, left: number, top: number): Move =>
  (camera, size) =>
    deltaY === 0 ? camera : zoomAt(camera, size, left, top, deltaY < 0 ? 1.25 : 0.8);

export interface TileSpot {
  level: number;
  x: number;
  z: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const visibleTiles = (camera: Camera, size: Size): TileSpot[] => {
  const level = Math.max(MIN_LEVEL, Math.min(0, Math.ceil(Math.log2(camera.scale) - 0.01)));
  const span = TILE_BLOCKS / 2 ** level;
  const from = toWorld(camera, size, 0, 0);
  const to = toWorld(camera, size, size.width, size.height);
  const tiles: TileSpot[] = [];
  for (let z = Math.floor(from.z / span); z <= Math.floor(to.z / span); z++) {
    for (let x = Math.floor(from.x / span); x <= Math.floor(to.x / span); x++) {
      const start = toScreen(camera, size, x * span, z * span);
      const end = toScreen(camera, size, (x + 1) * span, (z + 1) * span);
      tiles.push({
        level,
        x,
        z,
        left: Math.round(start.left),
        top: Math.round(start.top),
        right: Math.round(end.left),
        bottom: Math.round(end.top),
      });
    }
  }
  return tiles;
};
