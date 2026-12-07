"use client";
import { animate, motion, MotionConfig, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Shared motion for the site. Restrained on purpose: things settle into place like paper on a desk,
 * nothing bounces or glows. Springs are critically damped, offsets are 8 to 16 px, and every
 * entrance happens once. MotionRoot sets reducedMotion="user", so people who ask their system for
 * less motion get fades without movement.
 */

export const SPRING = {
  /** Headlines and section content: crisp, no over-travel. */
  settle: { type: "spring" as const, stiffness: 350, damping: 30 },
  /** Cards in a grid. */
  card: { type: "spring" as const, stiffness: 300, damping: 30 },
  /** The receipt stamp: lands hard, a little overshoot. */
  stamp: { type: "spring" as const, stiffness: 520, damping: 22 },
  /** Modal panels. */
  popup: { type: "spring" as const, visualDuration: 0.3, bounce: 0.12 },
};

/** Seconds between items in a staggered list; capped so a long grid never makes anyone wait. */
const STAGGER = 0.05;
const STAGGER_CAP = 8;

export function MotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** Fades and rises into place on mount, after `delay` ms. For above-the-fold choreography. */
export function Rise({ delay = 0, x = 0, y = 12, className, children }: { delay?: number; x?: number; y?: number; className?: string; children: ReactNode }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, x, y }} animate={{ opacity: 1, x: 0, y: 0 }} transition={{ ...SPRING.settle, delay: delay / 1000 }}>
      {children}
    </motion.div>
  );
}

/** Fades and rises the first time it scrolls into view. `index` staggers siblings. */
export function Reveal({ index = 0, y = 14, className, children }: { index?: number; y?: number; className?: string; children: ReactNode }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ ...SPRING.card, delay: Math.min(index, STAGGER_CAP) * STAGGER * 1.6 }}
    >
      {children}
    </motion.div>
  );
}

/**
 * One card in a grid, staggered by position on first mount. Data refetches keep the same keys, so
 * they update in place instead of replaying the cascade.
 */
export function StaggerItem({ index, className, children }: { index: number; className?: string; children: ReactNode }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRING.card, delay: Math.min(index, STAGGER_CAP) * STAGGER }}
    >
      {children}
    </motion.div>
  );
}

/**
 * A number that counts up the first time it is seen (about 0.8 s) and glides on later changes
 * (0.35 s). `format` turns the in-between values into text, so units and decimals stay right.
 */
export function AnimatedNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const reduce = useReducedMotion();
  const shown = useRef(0);
  // Start from zero when it will count up, so it does not flash the final value first.
  const [text, setText] = useState(() => format(reduce ? value : 0));
  const started = useRef(false);

  useEffect(() => {
    if (!seen) return;
    if (reduce) {
      shown.current = value;
      setText(format(value));
      return;
    }
    const first = !started.current;
    started.current = true;
    const controls = animate(first ? 0 : shown.current, value, {
      duration: first ? 0.8 : 0.35,
      ease: first ? [0.16, 1, 0.3, 1] : [0.33, 1, 0.68, 1],
      onUpdate: (v) => {
        shown.current = v;
        setText(format(v));
      },
    });
    return () => controls.stop();
    // format is a pure formatter recreated each render; the value is what drives the animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, value, reduce]);

  return (
    <span ref={ref} className={className}>
      {text}
    </span>
  );
}

/** The CALLED IT / MISSED stamp: dropped onto the receipt once it scrolls into view. */
export function Stamp({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, scale: 1.6, rotate: -9 }}
      whileInView={{ opacity: 1, scale: 1, rotate: -3 }}
      viewport={{ once: true, amount: 0.6 }}
      transition={{ ...SPRING.stamp, delay: 0.25 }}
    >
      {children}
    </motion.div>
  );
}
