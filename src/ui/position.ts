// Pure placement math, in viewport pixels.
export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Anchor {
  left: number;
  top: number;
  bottom: number;
}

const MARGIN = 8;
const clamp = (value: number, room: number) => Math.max(MARGIN, Math.min(value, room - MARGIN));

export const clampToViewport = ({ x, y }: Point, size: Size, viewport: Size): Point => ({
  x: clamp(x, viewport.width - size.width),
  y: clamp(y, viewport.height - size.height),
});

// Below the selection if it fits, else above. Without a selection rectangle
// (PDF viewer): top right, clear of the viewer's toolbar.
export function placeCard(anchor: Anchor | null, size: Size, viewport: Size): Point {
  if (!anchor) return clampToViewport({ x: viewport.width - size.width - 24, y: 64 }, size, viewport);
  const below = anchor.bottom + MARGIN;
  const fitsBelow = below + size.height + MARGIN <= viewport.height;
  const y = fitsBelow ? below : anchor.top - size.height - MARGIN;
  return clampToViewport({ x: anchor.left, y }, size, viewport);
}
