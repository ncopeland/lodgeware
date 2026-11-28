"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

export type JoinTile = {
  src: string;
  width: number;
  height: number;
};

const INTERVAL_MS = 4500;

export function JoinGallery({ tiles }: { tiles: JoinTile[] }) {
  const n = tiles.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const startX = useRef(0);
  const deltaX = useRef(0);
  const trackRef = useRef<HTMLDivElement>(null);

  const go = useCallback(
    (next: number) => {
      if (n <= 0) return;
      setIndex(((next % n) + n) % n);
    },
    [n],
  );

  useEffect(() => {
    if (paused || dragging || n <= 1) return;
    const id = window.setInterval(() => go(index + 1), INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [paused, dragging, index, go, n]);

  function onPointerDown(e: ReactPointerEvent) {
    if (e.button !== 0) return;
    setDragging(true);
    setPaused(true);
    startX.current = e.clientX;
    deltaX.current = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: ReactPointerEvent) {
    if (!dragging) return;
    deltaX.current = e.clientX - startX.current;
    const el = trackRef.current;
    if (el) {
      el.style.transform = `translateX(calc(${-index * 100}% + ${deltaX.current}px))`;
      el.style.transition = "none";
    }
  }

  function endDrag(e: ReactPointerEvent) {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const el = trackRef.current;
    if (el) {
      el.style.transition = "";
      el.style.transform = "";
    }
    const threshold = 48;
    if (deltaX.current <= -threshold) go(index + 1);
    else if (deltaX.current >= threshold) go(index - 1);
    deltaX.current = 0;
  }

  if (!n) return null;

  if (n === 0) return null;

  return (
    <div
      className={`join-gallery${paused ? " is-paused" : ""}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        if (!dragging) setPaused(false);
      }}
    >
      <div
        className="join-gallery-viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        role="region"
        aria-roledescription="carousel"
        aria-label="Lodge photos"
      >
        <div
          ref={trackRef}
          className="join-gallery-track"
          style={{ transform: `translateX(${-index * 100}%)` }}
        >
          {tiles.map((t) => (
            <figure key={t.src} className="join-gallery-slide">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={t.src}
                alt=""
                width={t.width}
                height={t.height}
                draggable={false}
                decoding="async"
              />
            </figure>
          ))}
        </div>
      </div>

      <div className="join-gallery-controls">
        <button
          type="button"
          className="join-gallery-btn"
          aria-label="Previous photo"
          onClick={() => {
            setPaused(true);
            go(index - 1);
          }}
        >
          ‹
        </button>
        <div className="join-gallery-dots" role="tablist" aria-label="Slides">
          {tiles.map((t, i) => (
            <button
              key={t.src}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Photo ${i + 1}`}
              className={`join-gallery-dot${i === index ? " is-active" : ""}`}
              onClick={() => {
                setPaused(true);
                go(i);
              }}
            />
          ))}
        </div>
        <button
          type="button"
          className="join-gallery-btn"
          aria-label="Next photo"
          onClick={() => {
            setPaused(true);
            go(index + 1);
          }}
        >
          ›
        </button>
        <button
          type="button"
          className="join-gallery-btn join-gallery-pause"
          aria-pressed={paused}
          aria-label={paused ? "Resume slideshow" : "Pause slideshow"}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? "▶" : "❚❚"}
        </button>
      </div>
      <p className="tiny muted join-gallery-hint">
        Drag or use arrows · auto-advances unless paused
      </p>
    </div>
  );
}
