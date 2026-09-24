"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tiny Flappy-style game shown as an optional distraction during
 * the ~10min analyze wait. Zero external assets, one canvas, one
 * button (space / click / tap = flap). Persists best score in
 * localStorage per browser.
 */

const W = 360;
const H = 520;
const BIRD_X = 90;
const BIRD_R = 12;
const GRAVITY = 0.45;
const JUMP_V = -7.2;
const PIPE_W = 54;
const PIPE_GAP = 150;
const PIPE_SPEED = 2.6;
const PIPE_SPACING = 220;
const GROUND_H = 40;

type Pipe = { x: number; gapY: number; passed: boolean };
type State = {
  birdY: number;
  birdV: number;
  pipes: Pipe[];
  score: number;
  status: "idle" | "playing" | "over";
  best: number;
};

export function WaitGame() {
  const [open, setOpen] = useState(false);
  const [best, setBest] = useState(0);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("clipengine.flappyBest");
      if (stored) setBest(parseInt(stored, 10) || 0);
    } catch {
      /* ignore */
    }
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 inline-flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-600 hover:text-white"
      >
        <span aria-hidden>🎮</span>
        Play a game while you wait
        {best > 0 ? (
          <span className="rounded bg-black px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            best {best}
          </span>
        ) : null}
      </button>
      {open ? <GameModal onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function GameModal({ onClose }: { onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<State>({
    birdY: H / 2,
    birdV: 0,
    pipes: [],
    score: 0,
    status: "idle",
    best: 0,
  });
  const [tick, setTick] = useState(0); // force re-render for UI overlays

  const reset = useCallback(() => {
    stateRef.current = {
      birdY: H / 2,
      birdV: 0,
      pipes: [makePipe(W)],
      score: 0,
      status: "idle",
      best: stateRef.current.best,
    };
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("clipengine.flappyBest");
      stateRef.current.best = stored ? parseInt(stored, 10) || 0 : 0;
    } catch {
      /* ignore */
    }
    reset();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [reset]);

  const flap = useCallback(() => {
    const s = stateRef.current;
    if (s.status === "idle") {
      s.status = "playing";
    }
    if (s.status === "over") {
      reset();
      stateRef.current.status = "playing";
      return;
    }
    s.birdV = JUMP_V;
  }, [reset]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === " " || e.key === "ArrowUp" || e.key === "w") {
        e.preventDefault();
        flap();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flap, onClose]);

  useEffect(() => {
    let raf: number;
    const step = () => {
      const s = stateRef.current;
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;

      // Sim
      if (s.status === "playing") {
        s.birdV += GRAVITY;
        s.birdY += s.birdV;

        for (const p of s.pipes) p.x -= PIPE_SPEED;
        // Spawn new pipe when rightmost is far enough left
        const last = s.pipes[s.pipes.length - 1];
        if (last && last.x < W - PIPE_SPACING) s.pipes.push(makePipe(W));
        // Cull off-screen
        s.pipes = s.pipes.filter((p) => p.x + PIPE_W > -20);

        // Score
        for (const p of s.pipes) {
          if (!p.passed && p.x + PIPE_W < BIRD_X - BIRD_R) {
            p.passed = true;
            s.score += 1;
          }
        }

        // Collisions
        if (s.birdY + BIRD_R > H - GROUND_H || s.birdY - BIRD_R < 0) {
          endGame(s);
        }
        for (const p of s.pipes) {
          if (
            BIRD_X + BIRD_R > p.x &&
            BIRD_X - BIRD_R < p.x + PIPE_W
          ) {
            if (
              s.birdY - BIRD_R < p.gapY - PIPE_GAP / 2 ||
              s.birdY + BIRD_R > p.gapY + PIPE_GAP / 2
            ) {
              endGame(s);
            }
          }
        }
      } else if (s.status === "idle") {
        // Gentle idle bob
        s.birdY = H / 2 + Math.sin(performance.now() / 300) * 6;
      }

      draw(ctx, s);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  const s = stateRef.current;
  // Re-read on tick so score/best/status overlays refresh.
  void tick;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="button"
        tabIndex={-1}
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-900 px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-white">
              Kill some time
            </div>
            <div className="text-[11px] text-zinc-500">
              space / tap to flap · esc to close
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:border-zinc-500"
          >
            Close
          </button>
        </div>
        <div
          onMouseDown={flap}
          onTouchStart={(e) => {
            e.preventDefault();
            flap();
          }}
          className="relative cursor-pointer select-none"
          style={{ width: W, height: H }}
        >
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            className="block h-full w-full"
          />
          <GameOverlay state={s} onFlap={flap} />
        </div>
      </div>
    </div>
  );
}

function GameOverlay({
  state,
  onFlap,
}: {
  state: State;
  onFlap: () => void;
}) {
  if (state.status === "idle") {
    return (
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
        <div className="rounded-md bg-black/60 px-3 py-2 text-sm text-white backdrop-blur">
          Tap / space to start
        </div>
        {state.best > 0 ? (
          <div className="rounded bg-black/50 px-2 py-1 text-[11px] text-zinc-300 backdrop-blur">
            best · {state.best}
          </div>
        ) : null}
      </div>
    );
  }
  if (state.status === "over") {
    return (
      <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50 text-center">
        <div className="text-3xl font-bold text-white">Game over</div>
        <div className="text-sm text-zinc-300">
          score <span className="font-mono text-white">{state.score}</span>
          {" · "}best <span className="font-mono text-white">{state.best}</span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFlap();
          }}
          className="mt-1 rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400"
        >
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded bg-black/40 px-3 py-1 font-mono text-lg text-white backdrop-blur">
      {state.score}
    </div>
  );
}

function makePipe(x: number): Pipe {
  const min = 90;
  const max = H - GROUND_H - PIPE_GAP - 90;
  const gapY = min + Math.random() * (max - min) + PIPE_GAP / 2;
  return { x, gapY, passed: false };
}

function endGame(s: State) {
  s.status = "over";
  if (s.score > s.best) {
    s.best = s.score;
    try {
      window.localStorage.setItem("clipengine.flappyBest", String(s.best));
    } catch {
      /* ignore */
    }
  }
}

function draw(ctx: CanvasRenderingContext2D, s: State) {
  // Sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(1, "#111827");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Distant "clip" cards drifting for flavor
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 4; i++) {
    const t = (performance.now() / 8000 + i * 0.25) % 1;
    const x = t * (W + 80) - 80;
    const y = 80 + i * 90;
    ctx.fillStyle = "#818cf8";
    ctx.fillRect(x, y, 60, 34);
  }
  ctx.globalAlpha = 1;

  // Pipes
  ctx.fillStyle = "#6366f1";
  for (const p of s.pipes) {
    const topH = p.gapY - PIPE_GAP / 2;
    const botY = p.gapY + PIPE_GAP / 2;
    ctx.fillRect(p.x, 0, PIPE_W, topH);
    ctx.fillRect(p.x, botY, PIPE_W, H - GROUND_H - botY);
    // Rims
    ctx.fillStyle = "#4f46e5";
    ctx.fillRect(p.x - 3, topH - 12, PIPE_W + 6, 12);
    ctx.fillRect(p.x - 3, botY, PIPE_W + 6, 12);
    ctx.fillStyle = "#6366f1";
  }

  // Ground
  ctx.fillStyle = "#0b1120";
  ctx.fillRect(0, H - GROUND_H, W, GROUND_H);
  ctx.fillStyle = "#1e293b";
  for (let x = -((performance.now() / 30) % 24); x < W; x += 24) {
    ctx.fillRect(x, H - GROUND_H, 12, 6);
  }

  // Bird
  const rot =
    s.status === "playing"
      ? Math.max(-0.5, Math.min(1.1, s.birdV / 10))
      : 0;
  ctx.save();
  ctx.translate(BIRD_X, s.birdY);
  ctx.rotate(rot);
  // Body
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(0, 0, BIRD_R, 0, Math.PI * 2);
  ctx.fill();
  // Beak
  ctx.fillStyle = "#f97316";
  ctx.beginPath();
  ctx.moveTo(BIRD_R - 2, -2);
  ctx.lineTo(BIRD_R + 8, 2);
  ctx.lineTo(BIRD_R - 2, 5);
  ctx.closePath();
  ctx.fill();
  // Eye
  ctx.fillStyle = "#111827";
  ctx.beginPath();
  ctx.arc(4, -4, 2, 0, Math.PI * 2);
  ctx.fill();
  // Wing
  ctx.fillStyle = "#eab308";
  ctx.beginPath();
  const wingT = Math.sin(performance.now() / 80) * 3;
  ctx.ellipse(-2, 2 + wingT, 8, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
