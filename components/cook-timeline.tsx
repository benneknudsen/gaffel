// Cooking-mode timeline band as a static SVG (wave 1), ported from the SVG
// branch of design/reference/assets/gaffel-timeline.js (buildStaticSvg).
// The props keep the prototype's API seam: changing activeIndex is setStep,
// and unmount cleanup (ResizeObserver disconnect) is destroy(), so the v2
// 3D mount can sit behind this same interface without changing callers.
// No canvas, no animation loop — nothing runs under reduced motion.

"use client";

import { Fragment, useEffect, useRef, useState } from 'react';
import { segmentLayout } from '@/lib/gaffel-timeline';

function fmt(n: number): number {
  return Number(n.toFixed(1));
}

export function CookTimeline({
  durationsSec,
  activeIndex,
}: {
  durationsSec: number[];
  activeIndex: number;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  // Fallback 640 before measuring (pad 12), as in the prototype's first paint.
  const [containerW, setContainerW] = useState(640);

  useEffect(() => {
    const svg = svgRef.current;
    // Measure the .cook__band container (including its padding), matching
    // renderStaticSvg's getBoundingClientRect() on the band element.
    const container = svg?.parentElement ?? svg;
    if (!container) return;
    const measure = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.round(rect.width || 320));
      setContainerW((prev) => (prev === w ? prev : w));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    // Cleanup corresponds to the prototype's destroy().
    return () => ro.disconnect();
  }, []);

  const layout = segmentLayout(durationsSec, containerW);
  const { trackY, barH, activeBarH, rx, rail, segments } = layout;
  const activeSeg =
    activeIndex >= 0 && activeIndex < segments.length ? segments[activeIndex] : null;
  const markerX = activeSeg ? activeSeg.cx : 0;

  return (
    <svg
      ref={svgRef}
      className="cook__band-svg"
      viewBox={`0 0 ${layout.viewW} ${layout.viewH}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x={rail.x}
        y={rail.y}
        width={rail.width}
        height={rail.height}
        rx={rail.rx}
        style={{ fill: 'var(--chalk)', fillOpacity: 0.12 }}
      />
      {segments.map((seg, i) => {
        const x = fmt(seg.x);
        const w = fmt(seg.width);
        if (i === activeIndex) {
          return (
            <Fragment key={i}>
              <rect
                data-seg-state="now"
                x={x}
                y={trackY - 2}
                width={w}
                height={activeBarH}
                rx={rx}
                style={{ fill: 'var(--terra)' }}
              />
              <rect
                x={x}
                y={trackY - 2}
                width={w}
                height={3.5}
                rx={1.75}
                style={{ fill: 'var(--chalk)', fillOpacity: 0.92 }}
              />
            </Fragment>
          );
        }
        const done = i < activeIndex;
        return (
          <rect
            key={i}
            data-seg-state={done ? 'done' : 'next'}
            x={x}
            y={trackY}
            width={w}
            height={barH}
            rx={rx}
            style={
              done
                ? { fill: 'var(--terra)', fillOpacity: 0.82 }
                : { fill: 'var(--chalk)', fillOpacity: 0.22 }
            }
          />
        );
      })}
      {activeSeg ? (
        <>
          <line
            data-marker-line=""
            x1={fmt(markerX)}
            y1={16}
            x2={fmt(markerX)}
            y2={trackY - 6}
            style={{
              stroke: 'var(--chalk)',
              strokeWidth: 2,
              strokeLinecap: 'round',
              strokeOpacity: 0.88,
            }}
          />
          <polygon
            data-marker-tip=""
            points={`${fmt(markerX)},${trackY - 5} ${fmt(markerX - 6)},26 ${fmt(markerX + 6)},26`}
            style={{ fill: 'var(--terra)' }}
          />
          <circle
            data-marker-dot=""
            cx={fmt(markerX)}
            cy={16}
            r={3.5}
            style={{ fill: 'var(--chalk)' }}
          />
        </>
      ) : null}
    </svg>
  );
}
