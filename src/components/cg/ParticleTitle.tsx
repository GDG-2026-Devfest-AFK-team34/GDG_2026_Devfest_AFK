"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/*
 * 화면이 바뀔 때마다 첫 제목(h1)의 글자 자리로 입자가 모여들고,
 * 입자가 흩어지면서 실제 글자가 드러난다 (Team Jackal ParticleReveal 기준).
 * 글자는 DOM에 그대로 있고 투명도만 잠시 바뀐다. 움직임 줄이기 설정이면 아무것도 하지 않는다.
 */

const GATHER_MS = 1500;
const FADE_MS = 520;
const MAX_PARTICLES = 5200;

type P = { x: number; y: number; sx: number; sy: number; delay: number; bright: boolean };

function glyphPoints(h1: HTMLElement): { x: number; y: number }[] {
  const box = h1.getBoundingClientRect();
  if (box.width < 4 || box.height < 4) return [];
  const mask = document.createElement("canvas");
  mask.width = Math.ceil(box.width);
  mask.height = Math.ceil(box.height);
  const m = mask.getContext("2d", { willReadFrequently: true });
  if (!m) return [];
  const style = window.getComputedStyle(h1);
  m.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  m.textBaseline = "middle";

  // 글자마다 실제 위치(줄바꿈 포함)를 Range로 읽어 같은 자리에 그린다.
  const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    for (let i = 0; i < text.length; i++) {
      if (!text[i].trim()) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getBoundingClientRect();
      if (!r.width) continue;
      m.fillText(text[i], r.left - box.left, r.top - box.top + r.height / 2);
    }
  }

  const data = m.getImageData(0, 0, mask.width, mask.height).data;
  const step = box.width * box.height > 120000 ? 3 : 2;
  const points: { x: number; y: number }[] = [];
  for (let y = 0; y < mask.height; y += step) {
    for (let x = 0; x < mask.width; x += step) {
      if (data[(y * mask.width + x) * 4 + 3] > 120) points.push({ x: box.left + x, y: box.top + y });
    }
  }
  return points.slice(0, MAX_PARTICLES);
}

function reveal(h1: HTMLElement): () => void {
  const points = glyphPoints(h1);
  if (!points.length) return () => {};

  const canvas = document.createElement("canvas");
  canvas.className = "cg-particle-title";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) { canvas.remove(); return () => {}; }
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  // 출발점: 배경 구체가 있는 쪽에서 흩어져 나온다.
  const ox = width < 768 ? width * 0.5 : width * 0.76;
  const oy = width < 768 ? Math.min(height * 0.24, 220) : height * 0.44;
  const spread = Math.min(width, height) * 0.3;
  const particles: P[] = points.map((p, i) => {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    return { x: p.x, y: p.y, sx: ox + Math.cos(a) * r, sy: oy + Math.sin(a) * r, delay: Math.random() * 320 + (i / points.length) * 260, bright: Math.random() < 0.2 };
  });

  const color = window.getComputedStyle(h1).color;
  h1.style.opacity = "0";
  const began = performance.now();
  let frame = 0;
  const draw = (now: number) => {
    const elapsed = now - began;
    const textIn = Math.max(0, Math.min(1, (elapsed - GATHER_MS + 150) / FADE_MS));
    h1.style.opacity = String(textIn);
    ctx.clearRect(0, 0, width, height);
    for (const p of particles) {
      const k = Math.max(0, Math.min(1, (elapsed - p.delay) / (GATHER_MS - 300)));
      const e = k * k * (3 - 2 * k);
      const sway = (1 - e) * 10;
      const x = p.sx + (p.x - p.sx) * e + Math.sin(elapsed * 0.004 + p.delay) * sway;
      const y = p.sy + (p.y - p.sy) * e + Math.cos(elapsed * 0.003 + p.delay) * sway;
      ctx.globalAlpha = (0.35 + e * 0.6) * (1 - textIn);
      ctx.fillStyle = p.bright ? "#9a9a9a" : color;
      const s = p.bright ? 2 : 1.5;
      ctx.fillRect(x, y, s, s);
    }
    if (elapsed < GATHER_MS + FADE_MS) frame = requestAnimationFrame(draw);
    else finish();
  };
  const finish = () => {
    cancelAnimationFrame(frame);
    h1.style.opacity = "";
    canvas.remove();
  };
  frame = requestAnimationFrame(draw);
  return finish;
}

export default function ParticleTitle() {
  const pathname = usePathname();
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop = () => {};
    const timer = window.setTimeout(() => {
      const h1 = document.querySelector<HTMLElement>("main h1, h1");
      if (h1) stop = reveal(h1);
    }, 80);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [pathname]);
  return null;
}
