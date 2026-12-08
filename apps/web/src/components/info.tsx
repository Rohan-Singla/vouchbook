"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Bubble width, and the gap kept from the screen edge. */
const WIDTH = 256;
const EDGE = 12;

/**
 * A small "i" beside a term that explains it in a sentence or two. Opens on hover or keyboard
 * focus, and on tap for touch screens; a tap outside, Escape or scrolling closes it. The bubble is
 * drawn on the page body, so scrolling tables and animated cards cannot clip it, and it is kept
 * on screen next to an edge.
 */
export function Info({ children, label = "What is this?" }: { children: ReactNode; label?: string }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const pinned = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const id = useId();

  const show = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - EDGE);
    setAt({ top: r.bottom + 8, left: Math.max(EDGE, left) });
  };
  const hide = () => {
    pinned.current = false;
    setAt(null);
  };

  useEffect(() => {
    if (!at) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !bubble.current?.contains(t)) hide();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", hide, { capture: true, passive: true });
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", hide, { capture: true });
      window.removeEventListener("resize", hide);
    };
  }, [at]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-describedby={at ? id : undefined}
        aria-expanded={!!at}
        onMouseEnter={show}
        onMouseLeave={() => !pinned.current && setAt(null)}
        onFocus={show}
        onBlur={() => !pinned.current && setAt(null)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          pinned.current = !pinned.current;
          if (pinned.current) show();
          else setAt(null);
        }}
        className="ml-1 inline-grid size-3.5 shrink-0 place-items-center rounded-full border border-paper-3/70 align-middle font-serif text-[9px] normal-case italic leading-none tracking-normal text-paper-3 hover:border-paper-2 hover:text-paper-2 focus-visible:outline focus-visible:outline-1 focus-visible:outline-paper-2"
      >
        i
      </button>
      {at &&
        createPortal(
          <span
            ref={bubble}
            id={id}
            role="tooltip"
            style={{ top: at.top, left: at.left, width: WIDTH }}
            className="fixed z-[60] block rounded-[6px] border border-rule bg-ink-3 px-3 py-2.5 text-left font-sans text-xs font-normal normal-case leading-relaxed tracking-normal text-paper-2 shadow-[0_8px_24px_rgba(0,0,0,0.3)]"
          >
            {children}
          </span>,
          document.body,
        )}
    </>
  );
}
