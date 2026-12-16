"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide, type SimulationNodeDatum, type SimulationLinkDatum } from "d3-force";
import { api } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";

type GNode = SimulationNodeDatum & { id: string; title: string; kind: "note" | "ghost" | "board"; deg: number };
type GLink = SimulationLinkDatum<GNode>;

function css(name: string) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

/** Сеть: заметки — кружки, ещё не созданные — серые, доски — квадраты. Тянуть поле, колесо — масштаб, щелчок — открыть. */
function NetworkView({ switcher }: { switcher: ReactNode }) {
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
        {switcher}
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

type Mode = "tree" | "net";

/** Граф связей: по умолчанию — схема-дерево от выбранной заметки, по желанию — сеть. */
export function GraphView() {
  const [mode, setMode] = useState<Mode>("tree");
  useEffect(() => { if (localStorage.getItem("mo-graph-mode") === "net") setMode("net"); }, []);
  const pick = (m: Mode) => { setMode(m); localStorage.setItem("mo-graph-mode", m); };
  const switcher = (
    <div className="gt-seg" role="group" aria-label="Вид графа">
      <button aria-pressed={mode === "tree"} onClick={() => pick("tree")}>Схема</button>
      <button aria-pressed={mode === "net"} onClick={() => pick("net")}>Сеть</button>
    </div>
  );
  return mode === "tree" ? <TreeView switcher={switcher} /> : <NetworkView switcher={switcher} />;
}

type RawNode = { id: string; title: string; kind: GNode["kind"] };
type TNode = { key: string; n?: RawNode; group?: string; children: TNode[] };

const ITarget = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
    <circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </svg>
);

/** Схема: выбранная заметка слева, вправо — то, с чем она связана, шаг за шагом.
 *  Каждая заметка показывается один раз — там, где до неё ближе всего. Много соседей — группируем по папкам. */
function TreeView({ switcher }: { switcher: ReactNode }) {
  const ws = useWs();
  const [g, setG] = useState<{ nodes: RawNode[]; edges: { source: string; target: string }[] } | null>(null);
  const [err, setErr] = useState("");
  const [root, setRoot] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ nodes: RawNode[]; edges: { source: string; target: string }[] }>("/api/graph").then(setG).catch((e) => setErr((e as Error).message));
  }, []);

  const info = useMemo(() => {
    if (!g) return null;
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const out = new Map<string, string[]>(), inn = new Map<string, string[]>();
    const add = (m: Map<string, string[]>, k: string, v: string) => { const a = m.get(k) ?? []; if (!a.includes(v)) a.push(v); m.set(k, a); };
    for (const e of g.edges) { if (byId.has(e.source) && byId.has(e.target)) { add(out, e.source, e.target); add(inn, e.target, e.source); } }
    const deg = (id: string) => new Set([...(out.get(id) ?? []), ...(inn.get(id) ?? [])]).size;
    const ranked = g.nodes.filter((n) => deg(n.id) > 0).sort((a, b) => deg(b.id) - deg(a.id) || a.title.localeCompare(b.title, "ru"));
    return { byId, out, inn, deg, ranked };
  }, [g]);

  // Центр: выбранный вручную → открытая заметка → прошлый выбор → самая связанная.
  const rootId = useMemo(() => {
    if (!info) return null;
    const ok = (id: string | null | undefined) => !!id && info.byId.has(id) && info.deg(id) > 0;
    if (ok(root)) return root!;
    if (ok(ws.view.note)) return ws.view.note!;
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("mo-graph-root") : null;
    if (ok(saved)) return saved!;
    return info.ranked[0]?.id ?? null;
  }, [info, root, ws.view.note]);

  const folderOf = useMemo(() => {
    const names = new Map(ws.tree.folders.map((f) => [f.id, f.name]));
    const m = new Map<string, string>();
    for (const n of ws.tree.notes) m.set(n.id, (n.folderId && names.get(n.folderId)) || "Без папки");
    for (const b of ws.tree.boards) m.set("board:" + b.id, (b.folderId && names.get(b.folderId)) || "Доски");
    return (n: RawNode) => n.kind === "ghost" ? "Ещё не созданы" : m.get(n.id) ?? "Без папки";
  }, [ws.tree]);

  const built = useMemo(() => {
    if (!info || !rootId) return null;
    const seen = new Set([rootId]);
    const top: TNode = { key: rootId, n: info.byId.get(rootId), children: [] };
    const queue = [top];
    while (queue.length) {
      const t = queue.shift()!;
      const id = t.n!.id;
      for (const x of [...(info.out.get(id) ?? []), ...(info.inn.get(id) ?? [])]) {
        if (seen.has(x)) continue;
        seen.add(x);
        const c: TNode = { key: x, n: info.byId.get(x), children: [] };
        t.children.push(c);
        queue.push(c);
      }
    }
    const group = (t: TNode) => {
      t.children.forEach(group);
      if (t.children.length <= 6) return;
      const by = new Map<string, TNode[]>();
      for (const c of t.children) { const f = folderOf(c.n!); by.set(f, [...(by.get(f) ?? []), c]); }
      const multi = [...by].filter(([, list]) => list.length >= 2);
      if (multi.length < 2) return;
      // Своя папка центра, доски и несозданные — в конце: сначала тематические разделы.
      const own = t.n ? folderOf(t.n) : "";
      const rank = (name: string) => (name === "Ещё не созданы" ? 3 : name === "Доски" ? 2 : name === own || name === "Без папки" ? 1 : 0);
      const singles = [...by].filter(([, list]) => list.length < 2).flatMap(([, list]) => list);
      t.children = [
        ...multi.sort((a, b) => rank(a[0]) - rank(b[0])).map(([name, list]) => ({ key: `${t.key}/${name}`, group: name, children: list })),
        ...singles,
      ];
    };
    group(top);
    const rest = g!.nodes.filter((n) => !seen.has(n.id) && n.kind !== "ghost").sort((a, b) => a.title.localeCompare(b.title, "ru"));
    return { top, rest };
  }, [info, rootId, folderOf, g]);

  // Подвести центр в поле зрения при смене центра.
  useEffect(() => {
    const el = scrollRef.current?.querySelector<HTMLElement>(".gt-card.root");
    el?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [rootId, built]);

  const term = q.trim().toLowerCase();
  useEffect(() => {
    if (!term) return;
    scrollRef.current?.querySelector<HTMLElement>(".gt-card.hit")?.scrollIntoView({ block: "center", inline: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [term]);

  // Тянуть поле мышью, как доску.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let st: { x: number; y: number; l: number; t: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || (e.target as HTMLElement).closest("button, a, input, select")) return;
      st = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
      el.classList.add("panning");
    };
    const move = (e: PointerEvent) => { if (st) { el.scrollLeft = st.l - (e.clientX - st.x); el.scrollTop = st.t - (e.clientY - st.y); } };
    const up = () => { st = null; el.classList.remove("panning"); };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => { el.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, [built]);

  const chooseRoot = (id: string) => { setRoot(id); localStorage.setItem("mo-graph-root", id); setClosed(new Set()); };
  const open = (n: RawNode) => {
    if (n.kind === "note") ws.openNote(n.id);
    else if (n.kind === "board") ws.openBoard(n.id.slice(6));
    else void ws.resolveAndOpen(n.title);
  };
  const toggle = (key: string) => setClosed((s) => { const x = new Set(s); if (x.has(key)) x.delete(key); else x.add(key); return x; });
  const count = (t: TNode): number => t.children.reduce((a, c) => a + (c.group ? count(c) : 1 + count(c)), 0);

  const card = (n: RawNode, isRoot: boolean) => {
    const hit = !!term && n.title.toLowerCase().includes(term);
    const Icon = n.kind === "board" ? I.IBoard : I.INote;
    return (
      <div className={`gt-card ${n.kind}${isRoot ? " root" : ""}${hit ? " hit" : ""}`}>
        <button className="gt-open" onClick={() => open(n)} title={n.kind === "ghost" ? "Заметки ещё нет — щёлкните, чтобы создать" : n.kind === "board" ? "Открыть доску" : "Открыть заметку"}>
          <Icon width={16} height={16} /><span>{n.title}</span>
        </button>
        {!isRoot && n.kind !== "ghost" && (
          <button className="gt-focus" onClick={() => chooseRoot(n.id)} title="Начать схему с неё" aria-label={`Начать схему с «${n.title}»`}><ITarget /></button>
        )}
      </div>
    );
  };

  const branch = (t: TNode, isRoot = false): ReactNode => {
    const shut = closed.has(t.key);
    const kids = t.children;
    return (
      <li key={t.key}>
        <div className="gt-item">
          {t.group
            ? <div className="gt-group"><I.IFolder width={14} height={14} />{t.group}<span>{count(t)}</span></div>
            : card(t.n!, isRoot)}
          {kids.length > 0 && (
            <button className="gt-toggle" aria-expanded={!shut} onClick={() => toggle(t.key)}
              title={shut ? "Показать ветку" : "Свернуть ветку"} aria-label={shut ? `Показать ветку: ${count(t)}` : "Свернуть ветку"}>
              {shut ? (t.group ? "+" : count(t)) : "−"}
            </button>
          )}
        </div>
        {kids.length > 0 && !shut && <ul>{kids.map((c) => branch(c))}</ul>}
      </li>
    );
  };

  if (err) return <div className="empty-state"><h2>Схема не построилась</h2><p>{err}</p></div>;
  const empty = info && info.ranked.length === 0;

  return (
    <div className="gt">
      <div className="gt-bar">
        {switcher}
        {info && info.ranked.length > 0 && (
          <label className="gt-root">Начать с
            <select className="input" value={rootId ?? ""} onChange={(e) => chooseRoot(e.target.value)}>
              {info.ranked.filter((n) => n.kind !== "ghost").map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
            </select>
          </label>
        )}
        <input className="input gt-search" placeholder="Найти на схеме" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Найти заметку на схеме" />
        <button className="icon-btn gt-close" onClick={() => ws.openPage(null)} aria-label="Закрыть граф" title="Закрыть граф"><I.IClose /></button>
      </div>
      <div className="gt-scroll" ref={scrollRef}>
        {!g ? <div className="gt-note">Строю схему…</div>
          : empty ? <div className="empty-state" style={{ paddingTop: "16vh" }}><h2>Связей пока нет</h2><p>Напишите в заметке [[Название другой заметки]] — здесь появится схема.</p></div>
          : built && <>
            <ul className="gt-tree">{branch(built.top, true)}</ul>
            {built.rest.length > 0 && (
              <section className="gt-rest" aria-label="Не связаны с центром">
                <h3>Не связаны с «{built.top.n!.title}»: {built.rest.length}</h3>
                <div>{built.rest.map((n) => (
                  <button key={n.id} className="chip" onClick={() => (info!.deg(n.id) > 0 ? chooseRoot(n.id) : open(n))} title={info!.deg(n.id) > 0 ? "Начать схему с неё" : "Открыть"}>{n.title}</button>
                ))}</div>
              </section>
            )}
          </>}
      </div>
    </div>
  );
}
