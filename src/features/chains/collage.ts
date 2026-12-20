// Living Collage layout engine. Pure and deterministic: the same moment count always gives the
// same composition, so cards never reshuffle. Geometry is in grid cells; the renderer scales it.
// Only verified contributions count (the server returns nothing else in `contributions`).

export type CollageTile = { col: number; row: number; w: number; h: number };
export type CollageLayout = {
  cols: number;
  rows: number;
  /** Height of one row relative to one column's width (1 = square cells). */
  cellAspect: number;
  tiles: CollageTile[];
  /** Moments not shown in this preview; drawn as "+N" on the last tile. */
  overflow: number;
};

const t = (col: number, row: number, w = 1, h = 1): CollageTile => ({ col, row, w, h });

// 3 cols × 3 rows: one hero, two beside it, a bottom row. Shared by 6 and the 7+ previews.
const SIX = [t(0, 0, 2, 2), t(2, 0), t(2, 1), t(0, 2), t(1, 2), t(2, 2)];

export function collageLayout(count: number): CollageLayout {
  const n = Math.max(0, Math.floor(count));
  switch (n) {
    case 0: return { cols: 1, rows: 0, cellAspect: 1, tiles: [], overflow: 0 };
    // Hero, ~16:10.
    case 1: return { cols: 1, rows: 1, cellAspect: 10 / 16, tiles: [t(0, 0)], overflow: 0 };
    // Diptych, two 3:4 prints side by side.
    case 2: return { cols: 2, rows: 1, cellAspect: 4 / 3, tiles: [t(0, 0), t(1, 0)], overflow: 0 };
    // Editorial triptych: first moment dominant on the left.
    case 3: return { cols: 3, rows: 2, cellAspect: 1, tiles: [t(0, 0, 2, 2), t(2, 0), t(2, 1)], overflow: 0 };
    // Balanced 2×2.
    case 4: return { cols: 2, rows: 2, cellAspect: 0.8, tiles: [t(0, 0), t(1, 0), t(0, 1), t(1, 1)], overflow: 0 };
    // Signature five: hero, two beside it, a wide moment and a small one under.
    case 5: return { cols: 3, rows: 3, cellAspect: 1, tiles: [t(0, 0, 2, 2), t(2, 0), t(2, 1), t(0, 2, 2, 1), t(2, 2)], overflow: 0 };
    case 6: return { cols: 3, rows: 3, cellAspect: 1, tiles: SIX, overflow: 0 };
    // A full 3×3 contact sheet reads well at exactly nine.
    case 9: return { cols: 3, rows: 3, cellAspect: 1, tiles: Array.from({ length: 9 }, (_, i) => t(i % 3, Math.floor(i / 3))), overflow: 0 };
    // 7, 8 and 10+: a representative six with "+N"; the album has the rest.
    default: return { cols: 3, rows: 3, cellAspect: 1, tiles: SIX, overflow: n - SIX.length };
  }
}

/** Pixel frames for a collage `width` wide with `gap` between tiles. */
export function collageFrames(layout: CollageLayout, width: number, gap: number) {
  const cell = (width - gap * (layout.cols - 1)) / layout.cols;
  const rowH = cell * layout.cellAspect;
  const height = layout.rows ? rowH * layout.rows + gap * (layout.rows - 1) : 0;
  const frames = layout.tiles.map((tile) => ({
    left: tile.col * (cell + gap),
    top: tile.row * (rowH + gap),
    width: tile.w * cell + (tile.w - 1) * gap,
    height: tile.h * rowH + (tile.h - 1) * gap,
  }));
  return { height, frames };
}
