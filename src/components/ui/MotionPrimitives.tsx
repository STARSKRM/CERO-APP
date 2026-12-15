import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Check, Moon, Shield, Sun } from 'lucide-react';
import { SnellGlass, useSnellNotify } from './SnellGlass';

export type ThemeMode = 'light' | 'dark' | 'stealth';

/* Velocity-preserving spring hook */
export function useSpring(
  target: number,
  config: { stiffness?: number; damping?: number; precision?: number } = {}
) {
  const stiffness = config.stiffness ?? 260;
  const damping = config.damping ?? 24;
  const precision = config.precision ?? 0.002;

  const [value, setValue] = useState(target);
  const stateRef = useRef({ pos: target, vel: 0, target });
  const rafRef = useRef(0);

  useEffect(() => {
    stateRef.current.target = target;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.032);
      last = now;
      const s = stateRef.current;
      const force = -stiffness * (s.pos - s.target) - damping * s.vel;
      s.vel += force * dt;
      s.pos += s.vel * dt;
      setValue(s.pos);

      if (Math.abs(s.pos - s.target) > precision || Math.abs(s.vel) > precision) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        s.pos = s.target;
        s.vel = 0;
        setValue(s.target);
        rafRef.current = 0;
      }
    };

    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(step);
    }

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [target, stiffness, damping, precision]);

  const setVelocity = useCallback((vel: number) => {
    stateRef.current.vel = vel;
  }, []);

  return [value, setVelocity] as const;
}

/* 22. Interruptible keep-mounted presence hook */
export function useKeepMountedPresence(isOpen: boolean, exitMs = 220) {
  const [mounted, setMounted] = useState(isOpen);
  const [visible, setVisible] = useState(isOpen);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isOpen) {
      setMounted(true);
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    }

    setVisible(false);
    timerRef.current = window.setTimeout(() => {
      setMounted(false);
    }, exitMs);

    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isOpen, exitMs]);

  return { mounted, visible };
}

/* 1. Theme switching with View Transition circular clip-path ripple */
export const ThemeRippleSwitcher: React.FC<{
  theme: ThemeMode;
  onChange: (next: ThemeMode) => void;
}> = ({ theme, onChange }) => {
  const notifySnell = useSnellNotify();
  const items: { id: ThemeMode; label: string; icon: React.ReactNode }[] = [
    { id: 'light', label: 'light', icon: <Sun className="w-3.5 h-3.5" /> },
    { id: 'dark', label: 'dark', icon: <Moon className="w-3.5 h-3.5" /> },
    { id: 'stealth', label: 'stealth', icon: <Shield className="w-3.5 h-3.5" /> },
  ];

  const handleSelect = (next: ThemeMode, e: React.MouseEvent<HTMLButtonElement>) => {
    if (next === theme) return;
    const x = e.clientX;
    const y = e.clientY;
    const maxR = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    if (typeof doc.startViewTransition === 'function') {
      const vt = doc.startViewTransition(() => {
        document.documentElement.setAttribute('data-theme', next);
        onChange(next);
      });
      vt.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${maxR}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 340,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            }
          );
          notifySnell?.();
        })
        .catch(() => {});
    } else {
      onChange(next);
      notifySnell?.();
    }
  };

  return (
    <SnellGlass radius={999} className="inline-flex items-center p-1 gap-0.5">
      {items.map((it) => {
        const active = theme === it.id;
        return (
          <button
            key={it.id}
            type="button"
            onClick={(e) => handleSelect(it.id, e)}
            aria-label={`${it.label} theme`}
            title={`${it.label} theme`}
            className="motion-detent relative px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer select-none"
            style={{
              backgroundColor: active ? 'var(--fg-primary)' : 'transparent',
              color: active ? 'var(--bg-canvas)' : 'var(--fg-secondary)',
            }}
          >
            {it.icon}
            <span className="hidden sm:inline lowercase">{it.label}</span>
          </button>
        );
      })}
    </SnellGlass>
  );
};

/* 2. Optimistic asymptotic progress bar (<80ms start, p += (0.92 - p) * 0.08, 160ms snap) */
export const AsymptoticProgressBar: React.FC<{ active: boolean }> = ({ active }) => {
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    let hideTimer = 0;
    let p = 0;

    if (active) {
      visibleRef.current = true;
      setVisible(true);
      p = 0.08;
      setProgress(p);
      let last = performance.now();
      const tick = (now: number) => {
        if (now - last >= 55) {
          last = now;
          p += (0.92 - p) * 0.08;
          setProgress(p);
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } else if (visibleRef.current) {
      setProgress(1);
      hideTimer = window.setTimeout(() => {
        visibleRef.current = false;
        setVisible(false);
        setProgress(0);
      }, 160);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [active]);

  if (!visible && !active) return null;

  return (
    <div
      aria-hidden="true"
      className="w-full h-[2px] rounded-full overflow-hidden transition-opacity duration-150"
      style={{
        opacity: visible ? 1 : 0,
        backgroundColor: 'var(--border-seam)',
      }}
    >
      <div
        className="h-full rounded-full transition-[width,opacity] duration-150 ease-out"
        style={{
          width: `${Math.round(progress * 100)}%`,
          background:
            'linear-gradient(90deg in oklch shorter hue, var(--accent-primary), var(--accent-cyan), var(--accent-violet))',
          boxShadow: 'var(--glow-focus)',
        }}
      />
    </div>
  );
};

/* 3. Skeleton transitions (1:1 zero-CLS fixed-attachment OKLCH sweep + 180ms blur crossfade) */
export const SkeletonCrossfade: React.FC<{
  loading: boolean;
  skeletonHeight?: number;
  children: React.ReactNode;
}> = ({ loading, skeletonHeight = 44, children }) => {
  return (
    <div className="relative">
      {loading && (
        <div
          className="motion-skeleton-sweep w-full rounded-[12px]"
          style={{ height: `${skeletonHeight}px` }}
          aria-hidden="true"
        />
      )}
      <div
        style={{
          opacity: loading ? 0 : 1,
          filter: loading ? 'blur(3px)' : 'blur(0px)',
          position: loading ? 'absolute' : 'relative',
          inset: loading ? 0 : undefined,
          pointerEvents: loading ? 'none' : 'auto',
          transition: 'opacity 180ms var(--ease-spatial), filter 180ms var(--ease-spatial)',
        }}
      >
        {children}
      </div>
    </div>
  );
};

/* 4. Input feedback (1px focus halo 140ms, damped 3-oscillation 280ms shake, valid checkmark) */
export interface FeedbackInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  valid?: boolean;
  shakeKey?: number;
}

export const FeedbackInput: React.FC<FeedbackInputProps> = ({
  invalid = false,
  valid = false,
  shakeKey = 0,
  className = '',
  style,
  ...props
}) => {
  const [offsetX, setOffsetX] = useState(0);

  useEffect(() => {
    if (!shakeKey) return;
    const start = performance.now();
    const duration = 280;
    let raf = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const decay = 1 - t;
      const x = Math.sin(t * Math.PI * 6) * 6 * decay;
      setOffsetX(t >= 1 ? 0 : x);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [shakeKey]);

  return (
    <div
      className="relative flex items-center"
      style={{ transform: `translate3d(${offsetX.toFixed(2)}px, 0, 0)` }}
    >
      <input
        {...props}
        data-invalid={invalid ? 'true' : 'false'}
        data-valid={valid ? 'true' : 'false'}
        className={`motion-focus-input w-full rounded-[12px] px-3.5 py-2.5 text-sm pr-9 ${className}`}
        style={style}
      />
      {valid && (
        <span
          className="absolute right-3 inline-flex items-center justify-center transition-all duration-150"
          style={{ color: 'var(--accent-emerald)' }}
          aria-hidden="true"
        >
          <Check className="w-4 h-4" />
        </span>
      )}
    </div>
  );
};

/* 5. Elastic overscroll (logarithmic 36px rubber-band pull + zeta=1.0 critically damped rebound) */
export const ElasticScrollArea = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { innerClassName?: string }
>(({ children, className = '', innerClassName = '', onScroll, ...props }, forwardedRef) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const [pullTarget, setPullTarget] = useState(0);
  const [springPull] = useSpring(pullTarget, { stiffness: 320, damping: 36, precision: 0.2 });
  const touchStartYRef = useRef<number | null>(null);
  const reboundTimerRef = useRef<number | null>(null);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      outerRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef]
  );

  const scheduleRebound = useCallback(() => {
    if (reboundTimerRef.current) window.clearTimeout(reboundTimerRef.current);
    reboundTimerRef.current = window.setTimeout(() => {
      setPullTarget(0);
    }, 90);
  }, []);

  const applyRubberPull = useCallback(
    (rawDelta: number) => {
      const el = outerRef.current;
      if (!el) return;
      const atTop = el.scrollTop <= 0 && rawDelta > 0;
      const atBottom =
        el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && rawDelta < 0;
      if (!atTop && !atBottom) return;
      const sign = rawDelta > 0 ? 1 : -1;
      const clamped = 36 * Math.log(1 + Math.min(180, Math.abs(rawDelta)) / 36);
      setPullTarget(sign * clamped);
      scheduleRebound();
    },
    [scheduleRebound]
  );

  return (
    <div
      ref={setRef}
      onScroll={onScroll}
      onWheel={(e) => {
        applyRubberPull(-e.deltaY * 0.45);
      }}
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchMove={(e) => {
        if (touchStartYRef.current === null) return;
        const dy = (e.touches[0]?.clientY ?? touchStartYRef.current) - touchStartYRef.current;
        applyRubberPull(dy);
      }}
      onTouchEnd={() => {
        touchStartYRef.current = null;
        setPullTarget(0);
      }}
      className={className}
      {...props}
    >
      <div
        className={innerClassName}
        style={{
          transform: `translate3d(0, ${springPull.toFixed(2)}px, 0)`,
          willChange: Math.abs(springPull) > 0.1 ? 'transform' : 'auto',
        }}
      >
        {children}
      </div>
    </div>
  );
});
ElasticScrollArea.displayName = 'ElasticScrollArea';

/* 6. Swipe actions (horizontal pointer drag revealing recessed OKLCH well, 84px or 0.5px/ms commit) */
export const SwipeActionRow: React.FC<{
  onCommitSwipe: () => void;
  actionLabel?: string;
  children: React.ReactNode;
}> = ({ onCommitSwipe, actionLabel = 'remove', children }) => {
  const [targetX, setTargetX] = useState(0);
  const [x, setVelocity] = useSpring(targetX, { stiffness: 300, damping: 28, precision: 0.4 });
  const dragRef = useRef({ active: false, startX: 0, startY: 0, lastX: 0, lastT: 0, vx: 0, locked: false });

  return (
    <div className="relative overflow-hidden rounded-[14px]">
      <div
        className="absolute inset-0 flex items-center justify-end pr-4 text-[11px] font-semibold uppercase tracking-wider"
        style={{
          backgroundColor: 'oklch(from var(--accent-crimson) l c h / 0.16)',
          color: 'var(--accent-crimson)',
          opacity: Math.min(1, Math.max(0, -x / 64)),
        }}
      >
        {actionLabel}
      </div>
      <div
        onPointerDown={(e) => {
          dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastT: performance.now(),
            vx: 0,
            locked: false,
          };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d.active) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          if (!d.locked && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            d.locked = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (!d.locked) return;
          const now = performance.now();
          const dt = Math.max(4, now - d.lastT);
          d.vx = (e.clientX - d.lastX) / dt;
          d.lastX = e.clientX;
          d.lastT = now;
          setTargetX(Math.min(0, Math.max(-120, dx)));
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          d.active = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          if (!d.locked) {
            setTargetX(0);
            return;
          }
          setVelocity(d.vx * 500);
          if (targetX <= -84 || d.vx <= -0.5) {
            setTargetX(-140);
            window.setTimeout(onCommitSwipe, 110);
          } else {
            setTargetX(0);
          }
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
          setTargetX(0);
        }}
        style={{
          transform: `translate3d(${x.toFixed(1)}px, 0, 0)`,
          touchAction: 'pan-y',
        }}
      >
        {children}
      </div>
    </div>
  );
};

/* 7. Hold to confirm (1000ms perimeter OKLCH ring + scale(0.982), early release reverses at 3.2x) */
export const HoldToConfirmButton: React.FC<{
  onConfirm: () => void;
  label: string;
  confirmLabel?: string;
  className?: string;
}> = ({ onConfirm, label, confirmLabel = 'hold 1s', className = '' }) => {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const progressRef = useRef(0);
  const rafRef = useRef(0);

  const runLoop = useCallback(
    (dir: 1 | -1) => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const speed = dir === 1 ? 1.0 : 3.2;
        const next = Math.max(0, Math.min(1, progressRef.current + dir * dt * speed));
        progressRef.current = next;
        setProgress(next);

        if (dir === 1 && next >= 1) {
          setHolding(false);
          progressRef.current = 0;
          setProgress(0);
          onConfirm();
          return;
        }
        if (dir === -1 && next <= 0) {
          rafRef.current = 0;
          return;
        }
        rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [onConfirm]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const r = 16;
  const circ = 2 * Math.PI * r;

  return (
    <button
      type="button"
      onPointerDown={() => {
        setHolding(true);
        runLoop(1);
      }}
      onPointerUp={() => {
        setHolding(false);
        if (progressRef.current < 1) runLoop(-1);
      }}
      onPointerLeave={() => {
        if (holding) {
          setHolding(false);
          runLoop(-1);
        }
      }}
      onPointerCancel={() => {
        setHolding(false);
        runLoop(-1);
      }}
      style={{
        transform: holding ? 'scale(0.982)' : 'scale(1)',
        transition: 'transform 140ms var(--ease-spatial)',
        borderColor: holding ? 'var(--accent-crimson)' : 'var(--border-seam)',
        color: holding ? 'var(--accent-crimson)' : 'var(--fg-secondary)',
      }}
      className={`relative inline-flex items-center gap-2 rounded-[14px] border px-3.5 py-2 text-xs font-medium cursor-pointer select-none ${className}`}
    >
      <svg className="w-4 h-4 -rotate-90 shrink-0" viewBox="0 0 38 38">
        <circle
          cx="19"
          cy="19"
          r={r}
          fill="none"
          stroke="var(--border-seam)"
          strokeWidth="3"
        />
        <circle
          cx="19"
          cy="19"
          r={r}
          fill="none"
          stroke="var(--accent-crimson)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - progress)}
        />
      </svg>
      <span>{holding ? confirmLabel : label}</span>
    </button>
  );
};

/* 8. Floating selection toolbar (10px above active item via useKeepMountedPresence + @starting-style) */
export const FloatingSelectionToolbar: React.FC<{
  open: boolean;
  children: React.ReactNode;
}> = ({ open, children }) => {
  const { mounted, visible } = useKeepMountedPresence(open, 200);
  if (!mounted) return null;

  return (
    <div
      className="motion-starting-popover absolute left-1/2 -translate-x-1/2 -top-12 z-40"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible
          ? 'translate3d(-50%, 0, 0) scale(1)'
          : 'translate3d(-50%, 6px, 0) scale(0.95)',
        transition: 'opacity 180ms var(--ease-spatial), transform 180ms var(--ease-spatial)',
      }}
    >
      <SnellGlass radius={999} className="px-2 py-1 flex items-center gap-1">
        {children}
      </SnellGlass>
    </div>
  );
};

/* 9. Canvas2D OKLCH micro-spark burst (10 particles, 420ms drag & fade on milestones/saves) */
export const SparkBurstCanvas: React.FC<{ triggerKey: number }> = ({ triggerKey }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!triggerKey) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const style = getComputedStyle(document.documentElement);
    const palette = [
      style.getPropertyValue('--accent-primary').trim(),
      style.getPropertyValue('--accent-cyan').trim(),
      style.getPropertyValue('--accent-gold').trim(),
      style.getPropertyValue('--accent-emerald').trim(),
    ].filter(Boolean);

    const cx = w * 0.5;
    const cy = h * 0.42;
    const sparks = Array.from({ length: 10 }, (_, i) => {
      const ang = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = 2.2 + Math.random() * 2.8;
      return {
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.8,
        r: 2 + Math.random() * 1.6,
        color: palette[i % palette.length] || 'oklch(0.762 0.156 234)',
      };
    });

    const start = performance.now();
    const duration = 420;
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      ctx.clearRect(0, 0, w, h);
      for (const s of sparks) {
        s.vx *= 0.94;
        s.vy = s.vy * 0.94 + 0.04;
        s.x += s.vx;
        s.y += s.vy;
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * (1 - t * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [triggerKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-screen h-screen pointer-events-none z-50"
    />
  );
};

/* 10. Multi-selection deck stack */
export const SelectionDeckStack: React.FC<{
  selectedCount: number;
  children: React.ReactNode;
}> = ({ selectedCount, children }) => {
  return (
    <div className="relative space-y-2">
      {selectedCount >= 2 && (
        <div className="flex justify-end">
          <SnellGlass radius={999} className="px-3 py-1 text-xs font-medium tabular-nums">
            {selectedCount} selected
          </SnellGlass>
        </div>
      )}
      <div className="space-y-2">
        {React.Children.map(children, (child, i) => {
          const fan = selectedCount >= 2 ? Math.min(2, i) : 0;
          return (
            <div
              style={{
                transform:
                  selectedCount >= 2
                    ? `translate3d(0, ${fan * 4}px, 0) scale(${1 - fan * 0.03})`
                    : 'translate3d(0, 0, 0) scale(1)',
                transition: 'transform 220ms var(--ease-spatial)',
              }}
            >
              {child}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* 11. Mechanical detent button */
export const DetentButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <button {...props} className={`motion-detent cursor-pointer ${className}`}>
    {children}
  </button>
);

/* 12. Shared SnellGlass FLIP sliding tabs */
export interface GlassTabItem<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
}

export function SlidingGlassTabs<T extends string>({
  tabs,
  value,
  onChange,
  className = '',
}: {
  tabs: GlassTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const prevBoxRef = useRef<DOMRect | null>(null);
  const notifySnell = useSnellNotify();

  useLayoutEffect(() => {
    const container = containerRef.current;
    const pill = pillRef.current;
    if (!container || !pill) return;
    const activeBtn = container.querySelector<HTMLButtonElement>(
      `[data-tab-id="${value}"]`
    );
    if (!activeBtn) return;

    const btnRect = activeBtn.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    const targetLeft = btnRect.left - cRect.left;
    const targetWidth = btnRect.width;

    pill.style.width = `${targetWidth}px`;
    pill.style.transform = `translate3d(${targetLeft}px, 0, 0)`;

    if (prevBoxRef.current) {
      const dx = prevBoxRef.current.left - btnRect.left;
      if (Math.abs(dx) > 1) {
        pill.animate(
          [
            {
              transform: `translate3d(${targetLeft + dx}px, 0, 0) scaleX(1.04)`,
            },
            {
              transform: `translate3d(${targetLeft}px, 0, 0) scaleX(1)`,
            },
          ],
          {
            duration: 240,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    }
    prevBoxRef.current = btnRect;
    notifySnell?.();
  }, [value, notifySnell]);

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center p-1 rounded-full ${className}`}
      style={{
        backgroundColor: 'var(--bg-well)',
        border: '1px solid var(--border-seam)',
      }}
    >
      <div
        ref={pillRef}
        className="absolute top-1 bottom-1 left-0 pointer-events-none"
        style={{ willChange: 'transform, width' }}
      >
        <SnellGlass radius={999} className="w-full h-full">
          <span className="sr-only">active tab</span>
        </SnellGlass>
      </div>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            data-tab-id={tab.id}
            onClick={() => onChange(tab.id)}
            className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors duration-150"
            style={{
              color: active ? 'var(--fg-primary)' : 'var(--fg-secondary)',
            }}
          >
            {tab.icon}
            <span className="lowercase">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* 13. Spring number counter */
export const SpringCounter: React.FC<{
  value: number;
  className?: string;
  suffix?: string;
}> = ({ value, className = '', suffix = '' }) => {
  const [display] = useSpring(value, { stiffness: 180, damping: 24, precision: 0.6 });
  return (
    <span className={`tabular-nums ${className}`}>
      {Math.round(display).toLocaleString()}
      {suffix}
    </span>
  );
};

/* 14. Pure FLIP expanding card */
export const FlipExpandingCard: React.FC<{
  title: string;
  summary: string;
  children: React.ReactNode;
}> = ({ title, summary, children }) => {
  const [expanded, setExpanded] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const childRef = useRef<HTMLDivElement | null>(null);
  const beforeRectRef = useRef<DOMRect | null>(null);

  const toggle = () => {
    if (cardRef.current) {
      beforeRectRef.current = cardRef.current.getBoundingClientRect();
    }
    setExpanded((v) => !v);
  };

  useLayoutEffect(() => {
    const card = cardRef.current;
    const prev = beforeRectRef.current;
    if (!card || !prev) return;
    const next = card.getBoundingClientRect();
    const sx = prev.width / Math.max(1, next.width);
    const sy = prev.height / Math.max(1, next.height);
    const dy = prev.top - next.top;

    card.animate(
      [
        { transform: `translate3d(0, ${dy}px, 0) scale3d(${sx}, ${sy}, 1)` },
        { transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    if (childRef.current) {
      childRef.current.animate(
        [
          { transform: `scale3d(${1 / sx}, ${1 / sy}, 1)` },
          { transform: 'scale3d(1, 1, 1)' },
        ],
        { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }
    beforeRectRef.current = null;
  }, [expanded]);

  return (
    <div
      ref={cardRef}
      onClick={toggle}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      }}
      className="motion-spotlight-card rounded-[16px] p-4 cursor-pointer origin-top"
      style={{ backgroundColor: 'var(--bg-well)' }}
    >
      <div ref={childRef} className="origin-top">
        <div className="flex items-center justify-between gap-3">
          <span className="heading-card text-sm lowercase">{title}</span>
          <span className="micro-meta" style={{ color: 'var(--fg-muted)' }}>
            {expanded ? 'less' : 'more'}
          </span>
        </div>
        <p className="mt-1 text-xs" style={{ color: 'var(--fg-secondary)' }}>
          {summary}
        </p>
        {expanded && <div className="mt-3 pt-2">{children}</div>}
      </div>
    </div>
  );
};

/* 15. Magnetic button (pull within 22px, 18% shell / 30% inner via damped rAF lerp) */
export const MagneticButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  children,
  className = '',
  style,
  ...props
}) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const innerRef = useRef<HTMLSpanElement | null>(null);
  const targetRef = useRef({ x: 0, y: 0 });
  const curRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef(0);

  const ensureLoop = useCallback(() => {
    if (rafRef.current) return;
    const step = () => {
      const c = curRef.current;
      const t = targetRef.current;
      c.x += (t.x - c.x) * 0.22;
      c.y += (t.y - c.y) * 0.22;
      if (btnRef.current) {
        btnRef.current.style.transform = `translate3d(${(c.x * 0.18).toFixed(2)}px, ${(c.y * 0.18).toFixed(2)}px, 0)`;
      }
      if (innerRef.current) {
        innerRef.current.style.transform = `translate3d(${(c.x * 0.30).toFixed(2)}px, ${(c.y * 0.30).toFixed(2)}px, 0)`;
      }
      if (Math.hypot(t.x - c.x, t.y - c.y) > 0.15) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        c.x = t.x;
        c.y = t.y;
        rafRef.current = 0;
      }
    };
    rafRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <button
      ref={btnRef}
      {...props}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist <= Math.max(rect.width, rect.height) * 0.5 + 22) {
          targetRef.current = {
            x: Math.max(-22, Math.min(22, dx)),
            y: Math.max(-22, Math.min(22, dy)),
          };
          ensureLoop();
        }
        props.onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        targetRef.current = { x: 0, y: 0 };
        ensureLoop();
        props.onPointerLeave?.(e);
      }}
      className={`motion-detent cursor-pointer ${className}`}
      style={style}
    >
      <span ref={innerRef} className="inline-flex items-center justify-center gap-2">
        {children}
      </span>
    </button>
  );
};

/* 16. Mouse spotlight card */
export const SpotlightCard: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  children,
  className = '',
  onPointerMove,
  ...props
}) => {
  return (
    <div
      {...props}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--spot-x', `${(e.clientX - r.left).toFixed(1)}px`);
        e.currentTarget.style.setProperty('--spot-y', `${(e.clientY - r.top).toFixed(1)}px`);
        onPointerMove?.(e);
      }}
      className={`motion-spotlight-card ${className}`}
    >
      {children}
    </div>
  );
};

/* 17. Icon cross-morph (160ms dual-SVG scale(0.55) rotate(-35deg) blur(2px) <-> normal) */
export const MorphIcon: React.FC<{
  active: boolean;
  activeIcon: React.ReactNode;
  idleIcon: React.ReactNode;
  className?: string;
}> = ({ active, activeIcon, idleIcon, className = 'w-4 h-4' }) => {
  return (
    <span className={`relative inline-flex items-center justify-center ${className}`}>
      <span
        className="absolute inset-0 inline-flex items-center justify-center"
        style={{
          opacity: active ? 1 : 0,
          transform: active ? 'scale(1) rotate(0deg)' : 'scale(0.55) rotate(-35deg)',
          filter: active ? 'blur(0px)' : 'blur(2px)',
          transition:
            'opacity 160ms var(--ease-spatial), transform 160ms var(--ease-spatial), filter 160ms var(--ease-spatial)',
        }}
      >
        {activeIcon}
      </span>
      <span
        className="absolute inset-0 inline-flex items-center justify-center"
        style={{
          opacity: active ? 0 : 1,
          transform: active ? 'scale(0.55) rotate(35deg)' : 'scale(1) rotate(0deg)',
          filter: active ? 'blur(2px)' : 'blur(0px)',
          transition:
            'opacity 160ms var(--ease-spatial), transform 160ms var(--ease-spatial), filter 160ms var(--ease-spatial)',
        }}
      >
        {idleIcon}
      </span>
    </span>
  );
};

/* 18. Expanding icon pill (grid-template-columns: 18px 0fr -> 18px 1fr) */
export const ExpandingIconPill: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    icon: React.ReactNode;
    label: string;
    expanded?: boolean;
  }
> = ({ icon, label, expanded, className = '', ...props }) => (
  <button
    {...props}
    data-expanded={expanded ? 'true' : undefined}
    className={`motion-expanding-pill motion-detent rounded-full px-2.5 py-1.5 gap-x-1.5 text-xs font-medium cursor-pointer ${className}`}
  >
    <span className="inline-flex items-center justify-center w-[18px]">{icon}</span>
    <span className="motion-expanding-pill-label lowercase">{label}</span>
  </button>
);

/* 19. Index-aware directional slide transition */
export const DirectionalSlideView: React.FC<{
  index: number;
  children: React.ReactNode;
}> = ({ index, children }) => {
  const prevIdxRef = useRef(index);
  const elRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const dir = index >= prevIdxRef.current ? 1 : -1;
    const changed = index !== prevIdxRef.current;
    prevIdxRef.current = index;
    if (!changed || !elRef.current) return;

    elRef.current.animate(
      [
        { opacity: 0.4, transform: `translate3d(${dir * 20}px, 0, 0)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [index]);

  return <div ref={elRef}>{children}</div>;
};

/* 20. FLIP sorted list */
export const FlipSortedList: React.FC<{
  orderKeys: string[];
  className?: string;
  children: React.ReactNode;
}> = ({ orderKeys, className = '', children }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prevTopsRef = useRef<Map<string, number>>(new Map());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const nodes = Array.from(container.children) as HTMLElement[];
    const nextTops = new Map<string, number>();

    nodes.forEach((node, idx) => {
      const key = orderKeys[idx] ?? String(idx);
      const top = node.getBoundingClientRect().top;
      nextTops.set(key, top);
      const prevTop = prevTopsRef.current.get(key);
      if (prevTop !== undefined) {
        const deltaY = prevTop - top;
        if (Math.abs(deltaY) > 0.5) {
          node.animate(
            [
              { transform: `translate3d(0, ${deltaY}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
      }
    });
    prevTopsRef.current = nextTops;
  }, [orderKeys]);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
};

/* 21. Pointer-captured drag reorder list with tilt + FLIP parting */
export function PointerReorderList<T extends { id: string }>({
  items,
  onReorder,
  renderItem,
}: {
  items: T[];
  onReorder: (next: T[]) => void;
  renderItem: (item: T, dragging: boolean) => React.ReactNode;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [tiltDeg, setTiltDeg] = useState(0);
  const dragStateRef = useRef({ id: '', startY: 0, lastX: 0, lastT: 0 });

  return (
    <FlipSortedList orderKeys={items.map((i) => i.id)} className="space-y-1.5">
      {items.map((item, idx) => {
        const isDragging = dragId === item.id;
        return (
          <div
            key={item.id}
            onPointerDown={(e) => {
              dragStateRef.current = {
                id: item.id,
                startY: e.clientY,
                lastX: e.clientX,
                lastT: performance.now(),
              };
              setDragId(item.id);
              setDragOffsetY(0);
              setTiltDeg(0);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!isDragging) return;
              const now = performance.now();
              const dt = Math.max(4, now - dragStateRef.current.lastT);
              const vx = (e.clientX - dragStateRef.current.lastX) / dt;
              dragStateRef.current.lastX = e.clientX;
              dragStateRef.current.lastT = now;

              const dy = e.clientY - dragStateRef.current.startY;
              setDragOffsetY(dy);
              setTiltDeg(Math.max(-3.5, Math.min(3.5, vx * 0.35)));

              if (dy > 34 && idx < items.length - 1) {
                const copy = [...items];
                [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                dragStateRef.current.startY += 34;
                setDragOffsetY(dy - 34);
                onReorder(copy);
              } else if (dy < -34 && idx > 0) {
                const copy = [...items];
                [copy[idx], copy[idx - 1]] = [copy[idx - 1], copy[idx]];
                dragStateRef.current.startY -= 34;
                setDragOffsetY(dy + 34);
                onReorder(copy);
              }
            }}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              setDragId(null);
              setDragOffsetY(0);
              setTiltDeg(0);
            }}
            onPointerCancel={() => {
              setDragId(null);
              setDragOffsetY(0);
              setTiltDeg(0);
            }}
            style={{
              position: 'relative',
              zIndex: isDragging ? 20 : 1,
              transform: isDragging
                ? `translate3d(0, ${dragOffsetY}px, 0) scale(1.025) rotate(${tiltDeg.toFixed(2)}deg)`
                : 'translate3d(0, 0, 0) scale(1)',
              boxShadow: isDragging ? '0 18px 36px -12px var(--glass-shadow)' : 'none',
              transition: isDragging ? 'none' : 'transform 220ms var(--ease-spatial)',
              touchAction: 'none',
            }}
          >
            {renderItem(item, isDragging)}
          </div>
        );
      })}
    </FlipSortedList>
  );
}

/* 23. Animated undo row + <SnellGlass> toast with 5000ms shrinking OKLCH timer */
export const CollapsibleGridRow: React.FC<{
  collapsed: boolean;
  children: React.ReactNode;
}> = ({ collapsed, children }) => (
  <div className="motion-collapsible-row" data-collapsed={collapsed ? 'true' : 'false'}>
    <div className="motion-collapsible-inner">{children}</div>
  </div>
);

export const UndoToast: React.FC<{
  open: boolean;
  message: string;
  onUndo: () => void;
  onExpire: () => void;
}> = ({ open, message, onUndo, onExpire }) => {
  const { mounted, visible } = useKeepMountedPresence(open, 200);
  const [remaining, setRemaining] = useState(1);

  useEffect(() => {
    if (!open) return;
    setRemaining(1);
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const frac = Math.max(0, 1 - (now - start) / 5000);
      setRemaining(frac);
      if (frac > 0) raf = requestAnimationFrame(step);
      else onExpire();
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [open, message, onExpire]);

  if (!mounted) return null;

  return (
    <div
      className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible
          ? 'translate3d(-50%, 0, 0) scale(1)'
          : 'translate3d(-50%, 10px, 0) scale(0.96)',
        transition: 'opacity 180ms var(--ease-spatial), transform 180ms var(--ease-spatial)',
      }}
    >
      <SnellGlass radius={18} className="overflow-hidden px-4 py-2.5 min-w-[230px]">
        <div className="flex items-center justify-between gap-4 text-xs">
          <span style={{ color: 'var(--fg-primary)' }}>{message}</span>
          <DetentButton
            type="button"
            onClick={onUndo}
            className="font-semibold lowercase"
            style={{ color: 'var(--accent-primary)' }}
          >
            undo
          </DetentButton>
        </div>
        <div
          className="mt-2 h-[2px] w-full rounded-full overflow-hidden"
          style={{ backgroundColor: 'var(--border-seam)' }}
        >
          <div
            className="h-full"
            style={{
              width: `${Math.round(remaining * 100)}%`,
              background:
                'linear-gradient(90deg in oklch shorter hue, var(--accent-primary), var(--accent-cyan))',
            }}
          />
        </div>
      </SnellGlass>
    </div>
  );
};

/* 24. Empty-state transition */
export const EmptyStateTransition: React.FC<{
  empty: boolean;
  title: string;
  subtitle: string;
  actionLabel: string;
  onAction: () => void;
  children: React.ReactNode;
}> = ({ empty, title, subtitle, actionLabel, onAction, children }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    wrapRef.current?.animate(
      [
        { opacity: 0, transform: 'scale(0.97)' },
        { opacity: 1, transform: 'scale(1)' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [empty]);

  return (
    <div ref={wrapRef} className="relative w-full">
      {empty ? (
        <div className="flex flex-col items-center text-center py-8 px-4">
          <svg
            width="36"
            height="36"
            viewBox="0 0 36 36"
            fill="none"
            className="mb-3"
            aria-hidden="true"
          >
            <circle cx="18" cy="18" r="14" stroke="var(--border-seam)" strokeWidth="1.5" />
            <circle cx="18" cy="18" r="5" fill="var(--fg-primary)" />
          </svg>
          <h2 className="heading-display text-lg">{title}</h2>
          <p className="mt-1.5 text-xs max-w-xs" style={{ color: 'var(--fg-secondary)' }}>
            {subtitle}
          </p>
          <MagneticButton
            type="button"
            onClick={onAction}
            className="mt-4 rounded-full px-4 py-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--fg-primary)',
              color: 'var(--bg-canvas)',
            }}
          >
            {actionLabel}
          </MagneticButton>
        </div>
      ) : (
        <div>{children}</div>
      )}
    </div>
  );
};
