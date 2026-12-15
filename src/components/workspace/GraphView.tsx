"use client";
import { useEffect, useRef, useState } from "react";
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide, type SimulationNodeDatum, type SimulationLinkDatum } from "d3-force";
import { api } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";

type GNode = SimulationNodeDatum & { id: string; title: string; kind: "note" | "ghost" | "board"; deg: number };
type GLink = SimulationLinkDatum<GNode>;

function css(name: string) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

/** Граф: заметки — кружки, ещё не созданные — серые, доски — квадраты. Тянуть поле, колесо — масштаб, щелчок — открыть. */
export function GraphView() {
  const ws = useWs();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [q, setQ] = useState("");
  const [orphans, setOrphans] = useState(true);
  const [data, setData] = useState<{ nodes: GNode[]; links: GLink[] } | null>(null);
  const [err, setErr] = useState("");
  const qRef = useRef("");
  qRef.current = q.toLowerCase();

  useEffect(() => {
    api<{ nodes: { id: string; title: string; kind: GNode["kind"] }[]; edges: { source: string; target: string }[] }>("/api/graph")
      .then((g) => {
        const deg = new Map<string, number>();
        for (const e of g.edges) { deg.set(e.source, (deg.get(e.source) ?? 0) + 1); deg.set(e.target, (deg.get(e.target) ?? 0) + 1); }
        setData({ nodes: g.nodes.map((n) => ({ ...n, deg: deg.get(n.id) ?? 0 })), links: g.edges.map((e) => ({ source: e.source, target: e.target })) });
      })
      .catch((e) => setErr((e as Error).message));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const nodes = data.nodes.filter((n) => orphans || n.deg > 0).map((n) => ({ ...n }));
    const ids = new Set(nodes.map((n) => n.id));
    const links = data.links.filter((l) => ids.has(l.source as string) && ids.has(l.target as string)).map((l) => ({ ...l }));
    const ctx = canvas.getContext("2d")!;
    let w = 0, h = 0;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const view = { x: 0, y: 0, k: nodes.length < 30 ? 1.2 : 1 };
    let hover: GNode | null = null;
    let dragNode: GNode | null = null;
    let raf = 0;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = w * dpr; canvas.height = h * dpr;
      draw();
    };
    const radius = (n: GNode) => 4 + Math.sqrt(n.deg) * 2.4;

    const sim = forceSimulation<GNode>(nodes)
      .force("link", forceLink<GNode, GLink>(links).id((d) => d.id).distance(110).strength(0.5))
      .force("charge", forceManyBody().strength(-320))
      .force("center", forceCenter(0, 0))
      .force("collide", forceCollide<GNode>().radius((d) => radius(d) + 6))
      .on("tick", () => draw());
    if (reduce) { sim.stop(); for (let i = 0; i < 300; i++) sim.tick(); }

    function draw() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const ink = css("--ink"), ink3 = css("--ink-4"), cobalt = css("--cobalt"), line = css("--line"), ok = css("--ok"), paper = css("--paper");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = paper; ctx.fillRect(0, 0, w, h);
        ctx.translate(w / 2 + view.x, h / 2 + view.y);
        ctx.scale(view.k, view.k);
        const term = qRef.current;
        const near = new Set<string>();
        if (hover) { near.add(hover.id); for (const l of links) { const s = l.source as GNode, t = l.target as GNode; if (s.id === hover.id) near.add(t.id); if (t.id === hover.id) near.add(s.id); } }
        ctx.lineWidth = 1 / view.k;
        for (const l of links) {
          const s = l.source as GNode, t = l.target as GNode;
          const hot = hover && (s.id === hover.id || t.id === hover.id);
          ctx.strokeStyle = hot ? cobalt : line;
          ctx.globalAlpha = hover && !hot ? 0.35 : 1;
          ctx.beginPath(); ctx.moveTo(s.x!, s.y!); ctx.lineTo(t.x!, t.y!); ctx.stroke();
        }
        for (const n of nodes) {
          const match = term && n.title.toLowerCase().includes(term);
          const dim = (hover && !near.has(n.id)) || (term && !match);
          ctx.globalAlpha = dim ? 0.25 : 1;
          ctx.fillStyle = n.kind === "ghost" ? ink3 : n.kind === "board" ? ok : cobalt;
          const r = radius(n);
          if (n.kind === "board") ctx.fillRect(n.x! - r, n.y! - r, r * 2, r * 2);
          else { ctx.beginPath(); ctx.arc(n.x!, n.y!, r, 0, Math.PI * 2); ctx.fill(); }
          if (match) { ctx.strokeStyle = ink; ctx.lineWidth = 2 / view.k; ctx.stroke(); ctx.lineWidth = 1 / view.k; }
          const showLabel = view.k > 0.9 || near.has(n.id) || match || n.deg >= 4;
          if (showLabel) {
            ctx.fillStyle = ink;
            ctx.font = `${12 / Math.max(view.k, 0.6)}px ${css("--font-ui") || "sans-serif"}`;
            ctx.textAlign = "center";
            const label = n.title.length > 32 ? n.title.slice(0, 31) + "…" : n.title;
            ctx.fillText(label, n.x!, n.y! + r + 13 / Math.max(view.k, 0.6));
          }
        }
        ctx.globalAlpha = 1;
      });
    }

    const toWorld = (cx: number, cy: number) => {
      const r = canvas.getBoundingClientRect();
      return { x: (cx - r.left - w / 2 - view.x) / view.k, y: (cy - r.top - h / 2 - view.y) / view.k };
    };
    const pick = (cx: number, cy: number) => {
      const p = toWorld(cx, cy);
      let best: GNode | null = null, bd = Infinity;
      for (const n of nodes) { const d = Math.hypot(n.x! - p.x, n.y! - p.y); if (d < radius(n) + 6 / view.k && d < bd) { best = n; bd = d; } }
      return best;
    };

    let pan: { x: number; y: number; vx: number; vy: number } | null = null;
    let moved = false;
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      moved = false;
      const n = pick(e.clientX, e.clientY);
      if (n) { dragNode = n; n.fx = n.x; n.fy = n.y; if (!reduce) sim.alphaTarget(0.25).restart(); }
      else pan = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    };
    const move = (e: PointerEvent) => {
      if (dragNode) { const p = toWorld(e.clientX, e.clientY); dragNode.fx = p.x; dragNode.fy = p.y; moved = true; draw(); return; }
      if (pan) { view.x = pan.vx + e.clientX - pan.x; view.y = pan.vy + e.clientY - pan.y; if (Math.abs(e.clientX - pan.x) + Math.abs(e.clientY - pan.y) > 3) moved = true; draw(); return; }
      const n = pick(e.clientX, e.clientY);
      if (n !== hover) { hover = n; canvas.style.cursor = n ? "pointer" : "grab"; draw(); }
    };
    const up = (e: PointerEvent) => {
      const n = dragNode;
      if (n) { n.fx = null; n.fy = null; sim.alphaTarget(0); }
      dragNode = null; pan = null;
      if (!moved) {
        const hit = n ?? pick(e.clientX, e.clientY);
        if (hit?.kind === "note") wsRef.current.openNote(hit.id);
        else if (hit?.kind === "board") wsRef.current.openBoard(hit.id.slice(6));
        else if (hit?.kind === "ghost") void wsRef.current.resolveAndOpen(hit.title);
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left - w / 2, my = e.clientY - r.top - h / 2;
      const k = Math.min(4, Math.max(0.2, view.k * Math.exp(-e.deltaY * 0.0015)));
      view.x = mx - ((mx - view.x) / view.k) * k;
      view.y = my - ((my - view.y) / view.k) * k;
      view.k = k;
      draw();
    };
    // Щипок двумя пальцами на телефоне.
    const touches = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; k: number } | null = null;
    const tstart = (e: PointerEvent) => { if (e.pointerType === "touch") { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k }; pan = null; dragNode = null; } } };
    const tmove = (e: PointerEvent) => { if (touches.has(e.pointerId)) { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pinch && touches.size === 2) { const [a, b] = [...touches.values()]; view.k = Math.min(4, Math.max(0.2, pinch.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)); moved = true; draw(); } } };
    const tend = (e: PointerEvent) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };

    canvas.addEventListener("pointerdown", tstart);
    canvas.addEventListener("pointermove", tmove);
    canvas.addEventListener("pointerup", tend);
    canvas.addEventListener("pointercancel", tend);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const redraw = () => draw();
    window.addEventListener("mo:graph-redraw", redraw);
    const mo = new MutationObserver(redraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      sim.stop(); cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect();
      window.removeEventListener("mo:graph-redraw", redraw);
      canvas.removeEventListener("pointerdown", tstart); canvas.removeEventListener("pointermove", tmove);
      canvas.removeEventListener("pointerup", tend); canvas.removeEventListener("pointercancel", tend);
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up); canvas.removeEventListener("wheel", wheel);
    };
  }, [data, orphans]);

  useEffect(() => { window.dispatchEvent(new Event("mo:graph-redraw")); }, [q]);

  if (err) return <div className="empty-state"><h2>Граф не построился</h2><p>{err}</p></div>;
  const empty = data && data.nodes.length === 0;

  return (
    <div className="graph-wrap">
      {empty ? (
        <div className="empty-state" style={{ paddingTop: "20vh" }}><h2>Связей пока нет</h2><p>Напишите в заметке [[Название другой заметки]] — здесь появится сеть.</p></div>
      ) : <canvas ref={canvasRef} aria-label="Граф связей между заметками. Для работы с клавиатуры используйте поиск ⌘K." role="img" />}
      <div className="graph-ui">
        <input className="input" placeholder="Подсветить по названию" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Подсветить заметки по названию" />
        <label className="chip" style={{ height: 34, gap: 6, background: "var(--sheet)", border: "1px solid var(--line)", cursor: "pointer" }}>
          <input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} />Без связей
        </label>
        <button className="icon-btn" style={{ background: "var(--sheet)", border: "1px solid var(--line)", width: 34, height: 34 }} onClick={() => ws.openPage(null)} aria-label="Закрыть граф" title="Закрыть граф"><I.IClose /></button>
      </div>
      {!empty && (
        <div className="graph-legend" aria-hidden>
          <span><i style={{ background: "var(--cobalt)" }} />заметка</span>
          <span><i style={{ background: "var(--ink-4)" }} />ещё не создана</span>
          <span><i style={{ background: "var(--ok)", borderRadius: 2 }} />доска</span>
        </div>
      )}
    </div>
  );
}
