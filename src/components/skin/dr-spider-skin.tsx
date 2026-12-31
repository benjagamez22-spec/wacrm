"use client";

import { useEffect, useRef } from "react";

export function DrSpiderSkin() {
  const spiderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!finePointer || reducedMotion) return;

    const node = spiderRef.current;
    if (!node) return;

    let frame = 0;
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    let targetX = x;
    let targetY = y;

    const onMove = (event: PointerEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
      const target = event.target as Element | null;
      const overForm = target?.closest(
        "input, textarea, select, [contenteditable='true']",
      );
      node.style.opacity = overForm ? "0.25" : "0.92";
      node.style.visibility = "visible";
    };
    const onLeave = () => {
      node.style.visibility = "hidden";
    };
    const tick = () => {
      x += (targetX - x) * 0.18;
      y += (targetY - y) * 0.18;
      node.style.transform = `translate3d(${x + 10}px, ${y + 12}px, 0)`;
      frame = requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -right-28 -top-28 size-[420px] bg-[url('/skins/dr-spider/web-corner.svg')] bg-contain bg-no-repeat opacity-30" />
        <div className="absolute -bottom-32 -left-28 size-[420px] rotate-180 bg-[url('/skins/dr-spider/web-corner.svg')] bg-contain bg-no-repeat opacity-25" />
      </div>
      <div
        ref={spiderRef}
        aria-hidden
        data-testid="dr-spider-cursor"
        className="pointer-events-none fixed left-0 top-0 z-40 size-[34px] opacity-90 drop-shadow-md will-change-transform"
        style={{ visibility: "hidden" }}
      >
        <svg viewBox="0 0 40 40" className="size-full" aria-hidden>
          <g
            fill="none"
            stroke="#1D4ED8"
            strokeLinecap="round"
            strokeWidth="2"
          >
            <path d="M16 16 8 10M16 20H6M16 24l-8 6M24 16l8-6M24 20h10M24 24l8 6" />
          </g>
          <ellipse cx="20" cy="23" rx="6.5" ry="7.5" fill="#D62828" />
          <circle cx="20" cy="15" r="6" fill="#D62828" />
          <circle cx="17.5" cy="14.5" r="2" fill="#FFFFFF" />
          <circle cx="22.5" cy="14.5" r="2" fill="#FFFFFF" />
          <circle cx="17.5" cy="14.5" r="0.8" fill="#111827" />
          <circle cx="22.5" cy="14.5" r="0.8" fill="#111827" />
        </svg>
      </div>
    </>
  );
}
