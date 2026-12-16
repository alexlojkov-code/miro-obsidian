"use client";
import { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, convertToExcalidrawElements, getCommonBounds, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, AppState } from "@excalidraw/excalidraw/types";
import { STICKY_COLORS, sticky } from "@/lib/templates";
import { noteIdFromUrl } from "@/lib/note-url";
import { SECTION_COLORS, cd, isSection, isSectionBg, isSticky, listSections, makeSection, sectionName, type El, type Section } from "./sections";
import { pressKey, runAction } from "./bridge";

/* ─── Иконки (24×24, линия, currentColor) ─── */
const P = (d: React.ReactNode) => function Icon(props: React.SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>{d}</svg>;
};
const ICursor = P(<path d="M5 3l14 7-6 2-2 6z" />);
const IHand = P(<path d="M8 12V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.5-3.5L3.8 13a1.5 1.5 0 0 1 2.5-1.6L8 13.5" />);
const ISticky = P(<><path d="M4 4h16v11l-5 5H4z" /><path d="M15 20v-5h5" /></>);
const IText = P(<path d="M5 6V4h14v2M12 4v16M9 20h6" />);
const ISquare = P(<rect x="4" y="5" width="16" height="14" rx="1.5" />);
const ICircle = P(<circle cx="12" cy="12" r="8" />);
const IDiamond = P(<path d="M12 3l9 9-9 9-9-9z" />);
const IArrow = P(<><path d="M5 19 19 5" /><path d="M10 5h9v9" /></>);
const IPen = P(<><path d="M4 20c3-1 5-3 9-7l4-4-2-2-4 4c-4 4-6 6-7 9z" /><path d="M15 5l4 4" /></>);
const IFrame = P(<><path d="M7 3v18M17 3v18M3 7h18M3 17h18" /></>);
const INote = P(<><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h4" /></>);
const IImage = P(<><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m4 18 5.5-5 4 3.5L16 14l4.5 4" /></>);
const IEraser = P(<><path d="M8 20h12M5.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 19H8.5z" /><path d="m9 12 5 5" /></>);
const IUndo = P(<path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2" />);
const IRedo = P(<path d="m15 7 5 5-5 5M20 12H9a5 5 0 0 0 0 10h2" />);
const ICopy = P(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>);
const ITrash = P(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />);
const ILock = P(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
const IFront = P(<><rect x="8" y="8" width="11" height="11" rx="1.5" fill="currentColor" fillOpacity=".18" /><path d="M5 15V6a1 1 0 0 1 1-1h9" /></>);
const IBack = P(<><rect x="5" y="5" width="11" height="11" rx="1.5" /><path d="M19 9v9a1 1 0 0 1-1 1H9" strokeDasharray="2 2" /></>);
const IStyle = P(<><circle cx="12" cy="12" r="8.5" /><circle cx="8.5" cy="10" r="1.2" fill="currentColor" /><circle cx="12" cy="7.5" r="1.2" fill="currentColor" /><circle cx="15.5" cy="10" r="1.2" fill="currentColor" /><path d="M12 20.5c-1.5 0-2-1-2-2s1-1.5 2-1.5h1.5" /></>);
const IGroup = P(<><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 2.5" /><rect x="7" y="7" width="5" height="5" /><rect x="12" y="12" width="5" height="5" /></>);
const IUngroup = P(<><rect x="4" y="4" width="7" height="7" /><rect x="13" y="13" width="7" height="7" /></>);
const IAlL = P(<><path d="M4 3v18" /><rect x="7" y="6" width="12" height="4" rx="1" /><rect x="7" y="14" width="7" height="4" rx="1" /></>);
const IAlC = P(<><path d="M12 3v18" /><rect x="5" y="6" width="14" height="4" rx="1" /><rect x="8" y="14" width="8" height="4" rx="1" /></>);
const IAlR = P(<><path d="M20 3v18" /><rect x="5" y="6" width="12" height="4" rx="1" /><rect x="10" y="14" width="7" height="4" rx="1" /></>);
const IAlT = P(<><path d="M3 4h18" /><rect x="6" y="7" width="4" height="12" rx="1" /><rect x="14" y="7" width="4" height="7" rx="1" /></>);
const IAlM = P(<><path d="M3 12h18" /><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="8" width="4" height="8" rx="1" /></>);
const IAlB = P(<><path d="M3 20h18" /><rect x="6" y="5" width="4" height="12" rx="1" /><rect x="14" y="10" width="4" height="7" rx="1" /></>);
const IDistH = P(<><path d="M4 4v16M20 4v16" /><rect x="9.5" y="7" width="5" height="10" rx="1" /></>);
const IDistV = P(<><path d="M4 4h16M4 20h16" /><rect x="7" y="9.5" width="10" height="5" rx="1" /></>);
const IOpen = P(<><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>);
const ITemplate = P(<><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M3.5 9h17M9.5 9v11" /></>);
const IList = P(<><path d="M9 6h11M9 12h11M9 18h11" /><rect x="3.5" y="4.5" width="3" height="3" rx=".5" /><rect x="3.5" y="10.5" width="3" height="3" rx=".5" /><rect x="3.5" y="16.5" width="3" height="3" rx=".5" /></>);
const IPlus = P(<path d="M12 5v14M5 12h14" />);
const IUp = P(<path d="m6 15 6-6 6 6" />);
const IDown = P(<path d="m6 9 6 6 6-6" />);
const ILeft = P(<path d="m15 6-6 6 6 6" />);
const IRight = P(<path d="m9 6 6 6-6 6" />);
const IClose = P(<path d="M6 6l12 12M18 6 6 18" />);
const IFocus = P(<><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" /></>);
const ISelectIn = P(<><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2.5" /><path d="M9 12h6M12 9v6" /></>);

export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ─── Общие помощники ─── */
type Ctx = { ex: ExcalidrawImperativeAPI; host: HTMLElement | null };

function viewCenter(ex: ExcalidrawImperativeAPI) {
  const st = ex.getAppState();
  return { x: st.width / 2 / st.zoom.value - st.scrollX, y: st.height / 2 / st.zoom.value - st.scrollY };
}

/** Заменить выбранные элементы через функцию и записать шаг в историю. */
function patch(ex: ExcalidrawImperativeAPI, ids: Set<string>, fn: (e: El) => Partial<El> | null) {
  ex.updateScene({
    elements: ex.getSceneElementsIncludingDeleted().map((e) => {
      if (!ids.has(e.id)) return e;
      const p = fn(e);
      return p ? newElementWith(e, p as never) : e;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/** Добавить элементы, выделить первый и (по желанию) начать в нём писать. */
function addAndEdit({ ex, host }: Ctx, els: El[], edit: boolean) {
  const main = els.find((e) => !("containerId" in e && e.containerId)) ?? els[0];
  ex.updateScene({
    elements: [...ex.getSceneElementsIncludingDeleted(), ...els],
    appState: { selectedElementIds: { [main.id]: true } } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  ex.setActiveTool({ type: "selection" });
  if (edit) setTimeout(() => pressKey(host, "Enter"), 40);
}

export function placeSticky(ctx: Ctx, at: { x: number; y: number } | null, bg: string, frameId: string | null = null) {
  const p = at ?? viewCenter(ctx.ex);
  const els = (convertToExcalidrawElements([sticky(p.x - 90, p.y - 90, "", bg) as never]) as El[]).map((e) => ({ ...e, frameId }) as El);
  addAndEdit(ctx, els, true);
}

/** Раздел, в который попадает точка (верхний). */
export function sectionAt(ex: ExcalidrawImperativeAPI, p: { x: number; y: number }): string | null {
  const s = listSections(ex.getSceneElements()).filter((f) => p.x >= f.x && p.x <= f.x + f.width && p.y >= f.y && p.y <= f.y + f.height);
  return s.length ? s[s.length - 1].id : null;
}

/* ─── Панель инструментов слева ─── */
export type Tool = "selection" | "hand" | "sticky" | "text" | "rectangle" | "ellipse" | "diamond" | "arrow" | "freedraw" | "frame" | "note" | "image" | "eraser";
const SHAPES = [
  { t: "rectangle" as const, label: "Прямоугольник", key: "R", Icon: ISquare },
  { t: "ellipse" as const, label: "Круг", key: "O", Icon: ICircle },
  { t: "diamond" as const, label: "Ромб", key: "D", Icon: IDiamond },
];

export function Toolbar({ active, onTool, stickyColor, onStickyColor, onUndo, onRedo, onSearch, onExport, onTemplate }: {
  active: string; onTool: (t: Tool) => void; stickyColor: string; onStickyColor: (c: string) => void; onUndo: () => void; onRedo: () => void;
  onSearch: () => void; onExport: () => void; onTemplate: () => void;
}) {
  const [shape, setShape] = useState<"rectangle" | "ellipse" | "diamond">("rectangle");
  const [flyout, setFlyout] = useState<null | "shape" | "sticky">(null);
  useEffect(() => { if (SHAPES.some((s) => s.t === active)) setShape(active as typeof shape); }, [active]);
  useEffect(() => { if (active !== "sticky") setFlyout((f) => (f === "sticky" ? null : f)); else setFlyout("sticky"); }, [active]);
  const ShapeIcon = SHAPES.find((s) => s.t === shape)!.Icon;
  const btn = (t: Tool, label: string, Icon: React.FC<React.SVGProps<SVGSVGElement>>, key?: string, extra?: React.ReactNode) => (
    <button className="bt" aria-pressed={active === t} onClick={() => { setFlyout(null); onTool(t); }} title={key ? `${label} — ${key}` : label} aria-label={label}>
      <Icon />{extra}
    </button>
  );
  return (
    <div className="bt-bar" role="toolbar" aria-label="Инструменты доски">
      <div className="bt-group">
        {btn("selection", "Выбрать", ICursor, "V")}
        {btn("hand", "Двигать холст", IHand, "H или пробел")}
      </div>
      <div className="bt-group">
        <button className="bt" aria-pressed={active === "sticky"} title="Стикер — N" aria-label="Стикер" onClick={() => onTool("sticky")}>
          <ISticky /><span className="bt-dot" style={{ background: stickyColor }} />
        </button>
        {btn("text", "Текст", IText, "T")}
        <button className="bt" aria-pressed={SHAPES.some((s) => s.t === active)} title="Фигура" aria-label="Фигура" aria-haspopup="menu" aria-expanded={flyout === "shape"}
          onClick={() => { onTool(shape); setFlyout((f) => (f === "shape" ? null : "shape")); }}>
          <ShapeIcon /><span className="bt-more" />
        </button>
        {btn("arrow", "Связь (стрелка)", IArrow, "A")}
        {btn("freedraw", "Карандаш", IPen, "P")}
        {btn("frame", "Раздел — обведите область", IFrame, "F")}
      </div>
      <div className="bt-group">
        {btn("note", "Положить заметку", INote)}
        {btn("image", "Картинка", IImage, "I")}
        {btn("eraser", "Ластик", IEraser, "E")}
        <button className="bt" onClick={() => { setFlyout(null); onTemplate(); }} title="Шаблон: канбан, SWOT, карта мыслей…" aria-label="Добавить шаблон"><ITemplate /></button>
      </div>
      <div className="bt-group bt-history">
        <button className="bt" onClick={onUndo} title="Отменить — Cmd/Ctrl+Z" aria-label="Отменить"><IUndo /></button>
        <button className="bt" onClick={onRedo} title="Повторить — Cmd/Ctrl+Shift+Z" aria-label="Повторить"><IRedo /></button>
      </div>
      <div className="bt-group bt-m">
        <button className="bt" onClick={onSearch} title="Найти на доске" aria-label="Найти на доске"><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg></button>
        <button className="bt" onClick={onExport} title="Сохранить картинкой" aria-label="Сохранить доску картинкой"><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg></button>
      </div>
      {flyout === "shape" && (
        <div className="bt-fly" role="menu" aria-label="Фигуры" style={{ top: 132 }}>
          {SHAPES.map((s) => (
            <button key={s.t} role="menuitem" className="bt" aria-pressed={active === s.t} title={`${s.label} — ${s.key}`} aria-label={s.label}
              onClick={() => { setShape(s.t); onTool(s.t); setFlyout(null); }}><s.Icon /></button>
          ))}
        </div>
      )}
      {flyout === "sticky" && (
        <div className="bt-fly" role="group" aria-label="Цвет стикера" style={{ top: 60 }}>
          {STICKY_COLORS.map((c) => (
            <button key={c.bg} className="sw-btn" aria-pressed={stickyColor === c.bg} title={c.name} aria-label={`Стикер: ${c.name.toLowerCase()}`}
              onClick={() => onStickyColor(c.bg)}><span style={{ background: c.bg }} /></button>
          ))}
          <span className="bt-hint">Щёлкните на доске</span>
        </div>
      )}
    </div>
  );
}

/* ─── Панель над выделением и «плюсы» для связанных стикеров ─── */
const INK = [
  { name: "Чёрный", c: "#1D222B" }, { name: "Синий", c: "#2F5BEA" }, { name: "Зелёный", c: "#1E8A4C" },
  { name: "Красный", c: "#D23B2E" }, { name: "Оранжевый", c: "#E07A10" }, { name: "Фиолетовый", c: "#7A4BD1" },
];
const FILLS = [{ name: "Без заливки", c: "transparent" }, ...STICKY_COLORS.map((s) => ({ name: s.name, c: s.bg }))];

type Kind = "sticky" | "shape" | "line" | "text" | "section" | "note" | "image" | "mixed";
function kindOf(els: El[]): Kind {
  const ks = new Set(els.map((e): Kind => {
    if (isSticky(e)) return "sticky";
    if (isSection(e)) return "section";
    if (e.type === "embeddable" && noteIdFromUrl(e.link)) return "note";
    if (e.type === "rectangle" || e.type === "ellipse" || e.type === "diamond") return "shape";
    if (e.type === "arrow" || e.type === "line" || e.type === "freedraw") return "line";
    if (e.type === "text") return "text";
    if (e.type === "image") return "image";
    return "mixed";
  }));
  return ks.size === 1 ? [...ks][0] : "mixed";
}

export function selectionOf(ex: ExcalidrawImperativeAPI): El[] {
  const st = ex.getAppState();
  return ex.getSceneElements().filter((e) => st.selectedElementIds[e.id] && !("containerId" in e && e.containerId) && !isSectionBg(e));
}

export function ContextBar({ ctx, st, sel, onOpenNote, styleOpen, onToggleStyle, onSticky }: {
  ctx: Ctx; st: AppState; sel: El[]; onOpenNote: (id: string) => void; styleOpen: boolean; onToggleStyle: () => void; onSticky: (c: string) => void;
}) {
  const { ex, host } = ctx;
  const barRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  useEffect(() => { if (barRef.current) setW(barRef.current.offsetWidth); });
  const busy = st.editingTextElement || st.newElement || st.selectedElementsAreBeingDragged || st.isResizing || st.isRotating || st.activeTool.type !== "selection" || st.multiElement;
  if (!sel.length || busy) return null;
  const [x1, y1, x2] = getCommonBounds(sel as never);
  const z = st.zoom.value;
  const sx = (x: number) => (x + st.scrollX) * z;
  const sy = (y: number) => (y + st.scrollY) * z;
  const withPlus = sel.length === 1 && ["rectangle", "ellipse", "diamond"].includes(sel[0].type) && !sel[0].locked;
  const top0 = sy(y1) - 58 - (sel.some(isSection) ? 26 : 0) - (withPlus ? 34 : 0);
  const below = top0 < 8;
  const minL = st.width > 760 ? 64 : 8; // не налезать на панель инструментов
  const left = Math.min(Math.max(minL, (sx(x1) + sx(x2)) / 2 - w / 2), Math.max(minL, st.width - w - 8));
  const top = below ? Math.min(sy(getCommonBounds(sel as never)[3]) + 14 + (withPlus ? 34 : 0), st.height - 56) : top0;

  const kind = kindOf(sel);
  const ids = new Set(sel.map((e) => e.id));
  const run = (n: string, v?: unknown) => runAction(ex, host, n, v);
  const many = sel.length > 1 && !sel.some(isSection);
  const grouped = sel.some((e) => e.groupIds.length > 0);
  const one = sel.length === 1 ? sel[0] : null;

  const fill = (c: string) => {
    patch(ex, ids, () => ({ backgroundColor: c, fillStyle: "solid" }));
    if (kind === "sticky") onSticky(c);
  };
  const ink = (c: string) => {
    const all = ex.getSceneElements();
    const withText = new Set(ids);
    for (const e of all) if ("containerId" in e && e.containerId && ids.has(e.containerId)) withText.add(e.id);
    patch(ex, withText, (e) => (e.type === "text" || kind === "line" || kind === "text" ? { strokeColor: c } : null));
  };
  const swatches = (list: { name: string; c: string }[], cur: string | undefined, set: (c: string) => void, label: string) => (
    <div className="cb-sw" role="group" aria-label={label}>
      {list.map((s) => (
        <button key={s.c} className="sw-btn" aria-pressed={cur === s.c} title={s.name} aria-label={`${label}: ${s.name.toLowerCase()}`} onClick={() => set(s.c)}>
          <span style={{ background: s.c === "transparent" ? "repeating-conic-gradient(#dfe2e8 0 25%, #fff 0 50%) 0 0/8px 8px" : s.c }} />
        </button>
      ))}
    </div>
  );

  let main: React.ReactNode = null;
  if (kind === "sticky") main = swatches(STICKY_COLORS.map((s) => ({ name: s.name, c: s.bg })), one?.backgroundColor, fill, "Цвет");
  else if (kind === "shape") main = <>{swatches(FILLS, one?.backgroundColor, fill, "Заливка")}<span className="cb-sep" />{swatches(INK, one?.strokeColor, (c) => patch(ex, ids, () => ({ strokeColor: c })), "Обводка")}</>;
  else if (kind === "line" || kind === "text") main = swatches(INK, one?.strokeColor, ink, "Цвет");
  else if (kind === "note" && one) {
    const nid = noteIdFromUrl(one.link);
    main = nid ? <button className="btn primary sm" onClick={() => onOpenNote(nid)}><IOpen width={14} height={14} />Открыть заметку</button> : null;
  } else if (kind === "section" && one) {
    main = <SectionControls ctx={ctx} section={one as Section} />;
  }

  return (
    <div ref={barRef} className="cbar" role="toolbar" aria-label="Действия с выделенным" style={{ left, top }}>
      {main}
      {main && <span className="cb-sep" />}
      {(kind === "sticky" || kind === "text" || kind === "shape") && <>
        <B label="Текст меньше — Cmd/Ctrl+Shift+<" onClick={() => run("decreaseFontSize")}><span className="cb-a sm">A</span></B>
        <B label="Текст больше — Cmd/Ctrl+Shift+>" onClick={() => run("increaseFontSize")}><span className="cb-a">A</span></B>
        <span className="cb-sep" />
      </>}
      {kind === "line" && sel.every((e) => e.type === "arrow") && <>
        <B label="Прямая" onClick={() => run("changeArrowType", "sharp")}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M5 19 19 5" /></svg></B>
        <B label="Плавная" onClick={() => run("changeArrowType", "round")}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M5 19C8 8 16 16 19 5" /></svg></B>
        <B label="Ломаная" onClick={() => run("changeArrowType", "elbow")}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M5 19v-7h14V5" /></svg></B>
        <span className="cb-sep" />
      </>}
      {many && <>
        <B label="По левому краю" onClick={() => run("alignLeft")}><IAlL /></B>
        <B label="По центру" onClick={() => run("alignHorizontallyCentered")}><IAlC /></B>
        <B label="По правому краю" onClick={() => run("alignRight")}><IAlR /></B>
        <B label="По верху" onClick={() => run("alignTop")}><IAlT /></B>
        <B label="По середине" onClick={() => run("alignVerticallyCentered")}><IAlM /></B>
        <B label="По низу" onClick={() => run("alignBottom")}><IAlB /></B>
        {sel.length > 2 && <>
          <B label="Равные промежутки по горизонтали" onClick={() => run("distributeHorizontally")}><IDistH /></B>
          <B label="Равные промежутки по вертикали" onClick={() => run("distributeVertically")}><IDistV /></B>
        </>}
        <span className="cb-sep" />
        <B label="Сгруппировать — Cmd/Ctrl+G" onClick={() => run("group")}><IGroup /></B>
        <B label="Собрать в раздел" onClick={() => wrapInSection(ctx)}><IFrame /></B>
        <span className="cb-sep" />
      </>}
      {grouped && <B label="Разгруппировать" onClick={() => run("ungroup")}><IUngroup /></B>}
      {kind !== "section" && <>
        <B label="Дублировать — Cmd/Ctrl+D" onClick={() => run("duplicateSelection")}><ICopy /></B>
        <B label="На передний план" onClick={() => run("bringToFront")}><IFront /></B>
        <B label="На задний план" onClick={() => run("sendToBack")}><IBack /></B>
        <B label="Закрепить на месте — Cmd/Ctrl+Shift+L" onClick={() => run("toggleElementLock")}><ILock /></B>
        {kind !== "note" && <B label="Все настройки стиля" pressed={styleOpen} onClick={onToggleStyle}><IStyle /></B>}
      </>}
      <B label="Удалить — Delete" onClick={() => run("deleteSelectedElements")}><ITrash /></B>
    </div>
  );
}

function B({ label, onClick, children, pressed }: { label: string; onClick: () => void; children: React.ReactNode; pressed?: boolean }) {
  return <button className="cb" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

function wrapInSection(ctx: Ctx) {
  const before = new Set(listSections(ctx.ex.getSceneElements()).map((s) => s.id));
  runAction(ctx.ex, ctx.host, "wrapSelectionInFrame");
  const all = ctx.ex.getSceneElements();
  const fresh = all.find((e) => isSection(e) && !before.has(e.id));
  if (fresh) patch(ctx.ex, new Set([fresh.id]), () => ({ name: `Раздел ${before.size + 1}`, customData: { order: Date.now() } } as never));
}

function SectionControls({ ctx, section }: { ctx: Ctx; section: Section }) {
  const [name, setName] = useState(section.name ?? "");
  useEffect(() => setName(section.name ?? ""), [section.id, section.name]);
  const save = () => { const v = name.trim(); if (v && v !== section.name) patch(ctx.ex, new Set([section.id]), () => ({ name: v } as never)); else setName(section.name ?? ""); };
  return <>
    <input className="cb-name" value={name} maxLength={80} aria-label="Название раздела" onChange={(e) => setName(e.target.value)} onBlur={save}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setName(section.name ?? ""); e.currentTarget.blur(); } }} />
    <span className="cb-sep" />
    <div className="cb-sw" role="group" aria-label="Цвет раздела">
      {SECTION_COLORS.map((c) => (
        <button key={c.name} className="sw-btn" aria-pressed={(cd(section)?.color ?? null) === c.bg} title={c.name} aria-label={`Цвет раздела: ${c.name.toLowerCase()}`}
          onClick={() => patch(ctx.ex, new Set([section.id]), (e) => ({ customData: { ...cd(e), color: c.bg } } as never))}>
          <span style={{ background: c.bg ?? "linear-gradient(135deg,#fff 45%,#d23b2e 46% 54%,#fff 55%)" }} />
        </button>
      ))}
    </div>
    <span className="cb-sep" />
    <button className="cb" title="Выделить всё внутри" aria-label="Выделить всё внутри раздела" onClick={() => runAction(ctx.ex, ctx.host, "selectAllElementsInFrame")}><ISelectIn /></button>
  </>;
}

/** Синие «+» по сторонам выделенного стикера или фигуры: новый такой же рядом, сразу со стрелкой. */
export function PlusHandles({ ctx, st, sel }: { ctx: Ctx; st: AppState; sel: El[] }) {
  const busy = st.editingTextElement || st.newElement || st.selectedElementsAreBeingDragged || st.isResizing || st.isRotating || st.activeTool.type !== "selection";
  const one = sel.length === 1 ? sel[0] : null;
  if (busy || !one || one.locked || !["rectangle", "ellipse", "diamond"].includes(one.type) || one.angle !== 0) return null;
  const z = st.zoom.value;
  const L = (one.x + st.scrollX) * z, T = (one.y + st.scrollY) * z, W = one.width * z, H = one.height * z;
  const off = 26;
  const spots = [
    { d: "right" as const, x: L + W + off, y: T + H / 2, label: "Добавить справа" },
    { d: "down" as const, x: L + W / 2, y: T + H + off, label: "Добавить снизу" },
    { d: "left" as const, x: L - off, y: T + H / 2, label: "Добавить слева" },
    { d: "up" as const, x: L + W / 2, y: T - off, label: "Добавить сверху" },
  ];
  return <>{spots.map((s) => (
    <button key={s.d} className="plus-h" style={{ left: s.x, top: s.y }} title={`${s.label} — со стрелкой`} aria-label={`${s.label} связанный элемент`}
      onClick={() => addLinked(ctx, one, s.d)}><IPlus width={14} height={14} /></button>
  ))}</>;
}

function addLinked(ctx: Ctx, src: El, dir: "up" | "down" | "left" | "right") {
  const { ex } = ctx;
  const gap = Math.max(80, Math.min(src.width, src.height) * 0.5);
  const dx = dir === "right" ? src.width + gap : dir === "left" ? -(src.width + gap) : 0;
  const dy = dir === "down" ? src.height + gap : dir === "up" ? -(src.height + gap) : 0;
  // Место занято — сначала дальше по той же линии (стрелка останется прямой), потом вбок.
  const others = ex.getSceneElements().filter((e) => !isSectionBg(e) && !isSection(e) && e.type !== "arrow" && e.type !== "line" && e.id !== src.id && !("containerId" in e && e.containerId));
  const hit = (x: number, y: number) => others.some((e) => x < e.x + e.width && x + src.width > e.x && y < e.y + e.height && y + src.height > e.y);
  const tries: [number, number][] = [];
  for (let k = 1; k <= 4; k++) tries.push([src.x + dx * k, src.y + dy * k]);
  for (let i = 1; i <= 4; i++) for (const sgn of [1, -1]) tries.push(dx ? [src.x + dx, src.y + sgn * i * (src.height + 30)] : [src.x + sgn * i * (src.width + 30), src.y + dy]);
  const [nx, ny] = tries.find(([x, y]) => !hit(x, y)) ?? tries[0];
  const nid = "n" + Math.random().toString(36).slice(2, 12);
  const copy = isSticky(src)
    ? { ...sticky(nx, ny, "", src.backgroundColor, nid), width: src.width, height: src.height }
    : {
        type: src.type, id: nid, x: nx, y: ny, width: src.width, height: src.height, backgroundColor: src.backgroundColor, strokeColor: src.strokeColor,
        fillStyle: src.fillStyle, strokeWidth: src.strokeWidth, roughness: src.roughness, roundness: src.roundness, label: { text: "", fontSize: 20, fontFamily: 2 },
      };
  const out = convertToExcalidrawElements([
    { type: src.type, id: "__src", x: src.x, y: src.y, width: src.width, height: src.height } as never,
    copy as never,
    { type: "arrow", x: src.x, y: src.y, start: { id: "__src" }, end: { id: nid }, strokeColor: "#1D222B", roughness: 0, strokeWidth: 2, endArrowhead: "arrow" } as never,
  ], { regenerateIds: false }) as El[];
  const arrow = out.find((e) => e.type === "arrow")!;
  // Концы стрелки — середины ближайших сторон, с небольшим зазором.
  const g = 8;
  const a0 = dir === "right" ? [src.x + src.width + g, src.y + src.height / 2] : dir === "left" ? [src.x - g, src.y + src.height / 2]
    : dir === "down" ? [src.x + src.width / 2, src.y + src.height + g] : [src.x + src.width / 2, src.y - g];
  const a1 = dir === "right" ? [nx - g, ny + src.height / 2] : dir === "left" ? [nx + src.width + g, ny + src.height / 2]
    : dir === "down" ? [nx + src.width / 2, ny - g] : [nx + src.width / 2, ny + src.height + g];
  const fixed = out.filter((e) => e.id !== "__src" && !("containerId" in e && e.containerId === "__src")).map((e) => {
    const base = { ...e, frameId: src.frameId } as El & { startBinding?: { elementId: string } | null; points?: number[][] };
    if (e.id === arrow.id) {
      if (base.startBinding) base.startBinding = { ...base.startBinding, elementId: src.id };
      Object.assign(base, { x: a0[0], y: a0[1], points: [[0, 0], [a1[0] - a0[0], a1[1] - a0[1]]], width: Math.abs(a1[0] - a0[0]), height: Math.abs(a1[1] - a0[1]) });
    }
    return base as El;
  });
  ex.updateScene({
    elements: [
      ...ex.getSceneElementsIncludingDeleted().map((e) => e.id === src.id ? newElementWith(e, { boundElements: [...(e.boundElements ?? []), { id: arrow.id, type: "arrow" }] } as never) : e),
      ...fixed,
    ],
    appState: { selectedElementIds: { [nid]: true } } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  setTimeout(() => pressKey(ctx.host, "Enter"), 40);
}

/* ─── Список разделов ─── */
export function SectionsPanel({ ctx, els, onClose }: { ctx: Ctx; els: readonly El[]; onClose: () => void }) {
  const { ex } = ctx;
  const list = listSections(els);
  const [cur, setCur] = useState(-1);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const go = (i: number) => {
    const s = list[(i + list.length) % list.length];
    if (!s) return;
    setCur((i + list.length) % list.length);
    ex.scrollToContent(s, { fitToViewport: true, viewportZoomFactor: 0.9, animate: !reducedMotion(), duration: 350 });
  };
  const reorder = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const order = new Map(list.map((s, k) => [s.id, k]));
    order.set(list[i].id, j); order.set(list[j].id, i);
    patch(ex, new Set(order.keys()), (e) => ({ customData: { ...cd(e), order: order.get(e.id) } } as never));
  };
  const add = () => {
    const st = ex.getAppState();
    const sel = selectionOf(ex);
    if (sel.length && !sel.some(isSection)) { wrapInSection(ctx); return; }
    const c = viewCenter(ex);
    const w = Math.round(Math.min(1400, st.width / st.zoom.value * 0.6)), h = Math.round(Math.min(900, st.height / st.zoom.value * 0.55));
    const s = makeSection(c.x - w / 2, c.y - h / 2, w, h, `Раздел ${list.length + 1}`, Date.now());
    ex.updateScene({ elements: [...ex.getSceneElementsIncludingDeleted(), s], appState: { selectedElementIds: { [s.id]: true } } as never, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    ex.setActiveTool({ type: "selection" });
  };
  const remove = (s: Section, withContent: boolean) => {
    setConfirm(null);
    if (withContent) {
      // Встроенное удаление: заодно отвяжет стрелки от удалённого.
      ex.updateScene({ appState: { selectedElementIds: { [s.id]: true } } as never });
      runAction(ex, ctx.host, "deleteSelectedElements");
      return;
    }
    const all = ex.getSceneElementsIncludingDeleted();
    ex.updateScene({
      elements: all.map((e) => {
        if (e.id === s.id) return newElementWith(e, { isDeleted: true });
        if (e.frameId !== s.id) return e;
        return isSectionBg(e) ? newElementWith(e, { isDeleted: true }) : newElementWith(e, { frameId: null } as never);
      }),
      appState: { selectedElementIds: {} } as never,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };
  const rename = (s: Section, v: string) => {
    setEditing(null);
    const t = v.trim();
    if (t && t !== s.name) patch(ex, new Set([s.id]), () => ({ name: t } as never));
  };

  return (
    <aside className="sec-panel" aria-label="Разделы доски">
      <header>
        <b>Разделы</b>
        {list.length > 1 && <span className="sec-nav">
          <button className="icon-btn" onClick={() => go(cur - 1)} title="Предыдущий раздел" aria-label="Предыдущий раздел"><ILeft /></button>
          <span aria-live="polite">{cur >= 0 ? `${cur + 1} из ${list.length}` : `${list.length}`}</span>
          <button className="icon-btn" onClick={() => go(cur + 1)} title="Следующий раздел" aria-label="Следующий раздел"><IRight /></button>
        </span>}
        <button className="icon-btn" onClick={onClose} title="Скрыть список" aria-label="Скрыть список разделов"><IClose /></button>
      </header>
      {!list.length ? (
        <div className="sec-empty">
          <p>Раздел — область с названием. Всё, что лежит внутри, двигается вместе с ней.</p>
          <p>Добавьте раздел кнопкой ниже или обведите область инструментом «Раздел».</p>
        </div>
      ) : (
        <ol className="sec-list">
          {list.map((s, i) => (
            <li key={s.id} aria-current={i === cur || undefined}>
              {editing === s.id ? (
                <input autoFocus defaultValue={s.name ?? ""} maxLength={80} aria-label="Новое название раздела"
                  onBlur={(e) => rename(s, e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }} />
              ) : confirm === s.id ? (
                <div className="sec-confirm" role="group" aria-label={`Удалить «${sectionName(s, i)}»`}>
                  <span>Удалить «{sectionName(s, i)}»?</span>
                  <button className="btn sm" onClick={() => remove(s, false)}>Только рамку</button>
                  <button className="btn sm danger" onClick={() => remove(s, true)}>Вместе с содержимым</button>
                  <button className="btn sm" onClick={() => setConfirm(null)}>Отмена</button>
                </div>
              ) : <>
                <button className="sec-go" onClick={() => go(i)} onDoubleClick={() => setEditing(s.id)} title="Показать раздел. Двойной щелчок — переименовать">
                  <span className="sec-dot" style={{ background: cd(s)?.color ?? "transparent" }} />
                  <span className="t">{sectionName(s, i)}</span>
                </button>
                <span className="sec-acts">
                  <button className="icon-btn" onClick={() => setEditing(s.id)} title="Переименовать" aria-label={`Переименовать «${sectionName(s, i)}»`}><svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg></button>
                  <button className="icon-btn" disabled={i === 0} onClick={() => reorder(i, -1)} title="Выше в списке" aria-label="Выше в списке"><IUp width={16} height={16} /></button>
                  <button className="icon-btn" disabled={i === list.length - 1} onClick={() => reorder(i, 1)} title="Ниже в списке" aria-label="Ниже в списке"><IDown width={16} height={16} /></button>
                  <button className="icon-btn" onClick={() => setConfirm(s.id)} title="Удалить раздел" aria-label={`Удалить «${sectionName(s, i)}»`}><ITrash width={16} height={16} /></button>
                </span>
              </>}
            </li>
          ))}
        </ol>
      )}
      <footer>
        <button className="btn sm" onClick={add}><IPlus width={16} height={16} />Новый раздел</button>
        {list.length > 0 && <button className="btn sm" onClick={() => ex.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.85, animate: !reducedMotion() })}><IFocus width={16} height={16} />Вся доска</button>}
      </footer>
    </aside>
  );
}

export { IList };
