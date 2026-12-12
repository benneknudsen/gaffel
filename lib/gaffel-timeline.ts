// Duration-proportional segment layout for the cooking-mode timeline band,
// ported verbatim (arithmetic only) from the SVG branch of
// design/reference/assets/gaffel-timeline.js: computeShares, computeLayout
// and the pad/gap choice of buildStaticSvg. No WebGL/three code, no DOM.

export const BASE_UNSET_SEC = 180;
export const MIN_CLAMP_SEC = 120;
export const MAX_CLAMP_SEC = 1500;

export interface SegmentLayoutEntry {
  i: number;
  startX: number;
  endX: number;
  cx: number;
  width: number;
  share: number;
}

export interface SegmentRect {
  i: number;
  x: number;
  width: number;
  cx: number;
  share: number;
}

export interface SegmentLayout {
  viewW: number;
  viewH: number;
  padX: number;
  gap: number;
  span: number;
  trackY: number;
  barH: number;
  activeBarH: number;
  rx: number;
  rail: { x: number; y: number; width: number; height: number; rx: number };
  segments: SegmentRect[];
  /** Marker x (segment centre) for every segment, in viewBox units. */
  markers: number[];
}

export function computeShares(rawSecs: number[]): number[] {
  const n = rawSecs.length;
  if (!(n > 0)) return [];
  const weights: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const sec = Number(rawSecs[i]);
    let eff = Number.isFinite(sec) && sec > 0 ? sec : BASE_UNSET_SEC;
    eff = Math.max(MIN_CLAMP_SEC, Math.min(MAX_CLAMP_SEC, eff));
    weights.push(eff);
    total += eff;
  }
  if (!(total > 0)) total = n * BASE_UNSET_SEC;

  const minShare = Math.min(0.11, 0.55 / n);
  const shares: number[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const sh = Math.max(minShare, weights[i] / total);
    shares.push(sh);
    sum += sh;
  }
  for (let i = 0; i < n; i++) {
    shares[i] = shares[i] / sum;
  }
  return shares;
}

export function computeLayout(shares: number[], totalSpan: number, gap: number): SegmentLayoutEntry[] {
  const n = shares.length;
  const safeGap = Math.max(0, Math.min(gap, (totalSpan * 0.25) / Math.max(1, n - 1)));
  const usable = Math.max(0.1, totalSpan - safeGap * Math.max(0, n - 1));
  let cursor = -totalSpan * 0.5;
  const out: SegmentLayoutEntry[] = [];
  for (let i = 0; i < n; i++) {
    const w = shares[i] * usable;
    out.push({
      i,
      startX: cursor,
      endX: cursor + w,
      cx: cursor + w * 0.5,
      width: w,
      share: shares[i],
    });
    cursor += w + safeGap;
  }
  return out;
}

/* Segment rectangles + marker x positions for the static SVG band, using
   buildStaticSvg's pad/gap choice (padX 6/gap 6 at containerW <= 360,
   otherwise 12/10) and geometry (viewW 640, viewH 84, trackY 46, barH 12,
   activeBarH 16, rx 4). Coordinates are in viewBox units. */
export function segmentLayout(durationsSec: number[], containerW: number): SegmentLayout {
  const viewW = 640;
  const viewH = 84;
  const padX = containerW <= 360 ? 6 : 12;
  const gap = containerW <= 360 ? 6 : 10;
  const span = viewW - padX * 2;
  const layout = computeLayout(computeShares(durationsSec), span, gap);
  const trackY = 46;
  const barH = 12;
  const activeBarH = 16;
  const rx = 4;

  const segments: SegmentRect[] = layout.map((seg) => {
    const x = seg.startX + viewW * 0.5;
    const w = Math.max(4, seg.width);
    return { i: seg.i, x, width: w, cx: x + w * 0.5, share: seg.share };
  });

  return {
    viewW,
    viewH,
    padX,
    gap,
    span,
    trackY,
    barH,
    activeBarH,
    rx,
    rail: { x: padX, y: trackY + 4, width: span, height: 4, rx: 2 },
    segments,
    markers: segments.map((s) => s.cx),
  };
}
