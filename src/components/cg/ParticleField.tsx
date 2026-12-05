"use client";

import { useEffect, useRef } from "react";

/*
 * 배경 파티클 구체 (Team Jackal 디자인 기준).
 * 화면에 흩어진 점들이 은색 구로 모이고, 천천히 자전하며, 마우스를 피하고,
 * 몇 초마다 금빛 파문이 구 표면을 지나간다(변경이 퍼지는 모습).
 * 장식 전용: 포인터 이벤트를 받지 않고 보조 기술에서 숨긴다.
 */

const LIGHT = normalize([-0.55, 0.75, 0.7]);
const GRAYS = Array.from({ length: 24 }, (_, i) => {
  const v = Math.round(20 + (i / 23) * 205);
  return `rgb(${v},${v},${v})`;
});
const GOLD = "rgb(189,138,31)";
const MORPH_MS = 2400;
const PULSE_EVERY_S = 4.6;

type Dot = { dx: number; dy: number; dz: number; sx: number; sy: number; seed: number; size: number };

function normalize(v: number[]) {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

function makeDots(count: number, width: number, height: number): Dot[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  let seed = 2026;
  const rand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = golden * i;
    return {
      dx: Math.cos(a) * r,
      dy: y,
      dz: Math.sin(a) * r,
      sx: rand() * width,
      sy: rand() * height,
      seed: rand(),
      size: 0.9 + rand() * 0.9,
    };
  });
}

export default function ParticleField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dots: Dot[] = [];
    const pointer = { x: -9999, y: -9999 };
    const began = performance.now();
    let frame = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      dots = makeDots(width < 768 ? 1300 : 2600, width, height);
      if (reduced) requestAnimationFrame(draw);
    };

    const layout = () => {
      if (width < 768) return { cx: width * 0.5, cy: Math.min(height * 0.24, 220), radius: width * 0.34, cap: 0.32 };
      return { cx: width * 0.76, cy: height * 0.44, radius: Math.min(width * 0.19, height * 0.34), cap: 0.62 };
    };

    const draw = (now: number) => {
      const t = (now - began) / 1000;
      const raw = reduced ? 1 : Math.min(1, (now - began) / MORPH_MS);
      const morph = raw * raw * (3 - 2 * raw);
      const { cx, cy, radius, cap } = layout();
      const spin = reduced ? 0.6 : t * 0.16;
      const tilt = -0.32;
      const breath = 1 + 0.012 * Math.sin(t * 1.36);
      const pulseAge = reduced ? 9 : t % PULSE_EVERY_S;
      const pulseFront = pulseAge * 1.25 - 1.1; // 구의 위(+1)에서 아래(-1)로 지나간다

      ctx.clearRect(0, 0, width, height);
      const cosS = Math.cos(spin), sinS = Math.sin(spin), cosT = Math.cos(tilt), sinT = Math.sin(tilt);

      for (const d of dots) {
        // 자전(Y축) 후 살짝 기울임(X축)
        const x1 = d.dx * cosS + d.dz * sinS;
        const z1 = -d.dx * sinS + d.dz * cosS;
        const y2 = d.dy * cosT - z1 * sinT;
        const z2 = d.dy * sinT + z1 * cosT;
        const persp = 1 / (1.9 - z2 * 0.55);
        const px = cx + x1 * radius * breath * persp * 1.35;
        const py = cy - y2 * radius * breath * persp * 1.35;

        const driftX = Math.sin(t * 0.26 + d.seed * 22) * 9;
        const driftY = Math.cos(t * 0.21 + d.seed * 18) * 9;
        let x = d.sx + driftX + (px - d.sx - driftX) * morph;
        let y = d.sy + driftY + (py - d.sy - driftY) * morph;

        const ddx = x - pointer.x, ddy = y - pointer.y;
        const dist2 = ddx * ddx + ddy * ddy;
        if (dist2 < 110 * 110) {
          const push = (1 - Math.sqrt(dist2) / 110) * 26;
          const len = Math.sqrt(dist2) || 1;
          x += (ddx / len) * push;
          y += (ddy / len) * push;
        }

        const light = Math.max(0, x1 * LIGHT[0] + y2 * LIGHT[1] + z2 * LIGHT[2]);
        const front = Math.min(1, Math.max(0, (z2 + 0.35) / 0.67));
        const ridge = Math.exp(-((y2 - pulseFront) ** 2) / 0.006) * front;
        const scatteredAlpha = 0.35 + d.seed * 0.3;
        const sphereAlpha = 0.08 + 0.82 * front;
        const alpha = (scatteredAlpha + (sphereAlpha - scatteredAlpha) * morph) * cap;
        if (alpha < 0.01) continue;

        const shade = morph > 0.5 ? Math.pow(light, 0.8) : d.seed * 0.6;
        ctx.globalAlpha = Math.min(1, alpha + ridge * 0.5 * morph);
        ctx.fillStyle = ridge * morph > 0.35 ? GOLD : GRAYS[Math.min(23, Math.round(shade * 23))];
        const s = d.size * (1 + ridge * 0.8 * morph);
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      if (!reduced) frame = requestAnimationFrame(draw);
    };

    const onMove = (e: PointerEvent) => { pointer.x = e.clientX; pointer.y = e.clientY; };
    const onLeave = () => { pointer.x = -9999; pointer.y = -9999; };
    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(draw);
    };

    resize();
    frame = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="cg-particle-field" aria-hidden="true" />;
}
