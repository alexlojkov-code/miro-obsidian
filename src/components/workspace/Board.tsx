"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Excalidraw, MainMenu, convertToExcalidrawElements, getSceneVersion, viewportCoordsToSceneCoords, CaptureUpdateAction,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI, AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { api, ApiError } from "./api";
import { useWs } from "./Workspace";
import { DND_NOTE } from "./Sidebar";
import { STICKY_COLORS, TEMPLATES, type TemplateId } from "@/lib/templates";
import { TemplateDialog } from "./TemplateDialog";
import { noteIdFromUrl, noteUrl, NOTE_URL_PREFIX } from "@/lib/note-url";
import * as I from "./icons";
import { HistoryDialog } from "./History";
import { ShareDialog } from "./Share";
import { ContextBar, IList, PlusHandles, SectionsPanel, Toolbar, placeSticky, sectionAt, selectionOf, type Tool } from "./board/BoardUI";
import { listSections, syncSections } from "./board/sections";
import { runAction } from "./board/bridge";

declare global { interface Window { EXCALIDRAW_ASSET_PATH?: string } }
if (typeof window !== "undefined") window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";

type BoardData = {
  board: { id: string; title: string; version: number; folderId: string | null; pinned: boolean; scene: { elements: ExcalidrawElement[]; appState?: Record<string, unknown>; skeleton?: unknown[] } };
  files: { id: string; mimeType: string; dataURL: string; created: string }[];
};
type Card = { id: string; title: string; excerpt: string } | "missing";

// Карточки заметок на всех досках: общий кэш, чтобы не запрашивать одно и то же.
const cardCache = new Map<string, Card>();
const cardListeners = new Set<() => void>();
let cardQueue = new Set<string>();
let cardTimer = 0;
function requestCards(ids: string[], force = false) {
  for (const id of ids) if (force || !cardCache.has(id)) cardQueue.add(id);
  if (!cardQueue.size) return;
  clearTimeout(cardTimer);
  cardTimer = window.setTimeout(async () => {
    const batch = [...cardQueue]; cardQueue = new Set();
    try {
      const r = await api<{ cards: { id: string; title: string; excerpt: string }[] }>("/api/note-cards", { body: { ids: batch } });
      for (const id of batch) cardCache.set(id, r.cards.find((c) => c.id === id) ?? "missing");
      cardListeners.forEach((f) => f());
    } catch { /* карточки покажут «загружаю» */ }
  }, 60);
}

function NoteCard({ noteId, onOpen }: { noteId: string; onOpen: (id: string) => void }) {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((x) => x + 1);
    cardListeners.add(f);
    requestCards([noteId]);
    return () => { cardListeners.delete(f); };
  }, [noteId]);
  const c = cardCache.get(noteId);
  if (c === "missing") return <div className="note-card missing"><b>Заметка удалена</b><p>Её можно вернуть из корзины.</p></div>;
  return (
    <div className="note-card">
      <b>{c?.title ?? "…"}</b>
      <p>{c?.excerpt || (c ? "Пустая заметка" : "")}</p>
      <button className="btn sm open" onClick={() => onOpen(noteId)}><I.IOpen width={14} />Открыть</button>
    </div>
  );
}

const VIEW_KEY = (id: string) => `mo-view-${id}`;

export function Board({ id, theme }: { id: string; theme: "light" | "dark" }) {
  const ws = useWs();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const [data, setData] = useState<BoardData | null>(null);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<"" | "dirty" | "saving" | "saved" | "error">("");
  const [modal, setModal] = useState<"history" | "share" | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean; actions?: { label: string; run: () => void }[] } | null>(null);
  const [notePicker, setNotePicker] = useState(false);
  const [tool, setTool] = useState("selection");
  const [placing, setPlacing] = useState(false);
  const [, setTick] = useState(0);
  const [ready, setReady] = useState(false);
  const raf = useRef(0);
  const lastSync = useRef("");
  const lastUi = useRef("");
  const lastChange = useRef("");
  const [showSections, setShowSections] = useState(() => { try { return localStorage.getItem("mo-sections") === "1"; } catch { return false; } });
  const [styleOpen, setStyleOpen] = useState(false);
  const [stickyColor, setStickyColor] = useState<string>(() => { try { return localStorage.getItem("mo-sticky") || STICKY_COLORS[0].bg; } catch { return STICKY_COLORS[0].bg; } });
  const exApi = useRef<ExcalidrawImperativeAPI | null>(null);
  const version = useRef(0);
  const savedSceneVersion = useRef(-1);
  const uploaded = useRef(new Set<string>());
  const timer = useRef(0);
  const saving = useRef(false);
  const dirty = useRef(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const needFit = useRef(false);
  // Показ по разделам: номер текущего раздела или null.
  const [show, setShow] = useState<number | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const showFrom = useRef<{ scrollX: number; scrollY: number; zoom: number } | null>(null);

  useEffect(() => {
    let alive = true;
    api<BoardData>(`/api/boards/${id}`).then((d) => {
      if (!alive) return;
      version.current = d.board.version;
      d.files.forEach((f) => uploaded.current.add(f.id));
      // Заготовка (шаблон): превращаем в настоящие элементы.
      if (d.board.scene.skeleton?.length && !d.board.scene.elements.length) {
        d.board.scene.elements = (convertToExcalidrawElements(d.board.scene.skeleton as never, { regenerateIds: false }) as ExcalidrawElement[])
          .map((el) => {
            const nid = (el.customData as { noteCard?: unknown } | undefined)?.noteCard;
            if (typeof nid !== "string") return el;
            return { ...el, type: "embeddable", link: noteUrl(nid), customData: undefined, backgroundColor: "transparent", strokeColor: "transparent", strokeWidth: 0, roughness: 0, roundness: { type: 3 }, fillStyle: "solid" } as unknown as ExcalidrawElement;
          });
        dirty.current = true;
      }
      const ids = d.board.scene.elements.map((e) => noteIdFromUrl(e.link)).filter(Boolean) as string[];
      requestCards(ids, true);
      setTitle(d.board.title);
      setData(d);
    }).catch((e) => setErr((e as Error).message));
    return () => { alive = false; };
  }, [id]);

  const save = useCallback(async (opts: { force?: boolean; keepalive?: boolean } = {}) => {
    clearTimeout(timer.current);
    timer.current = 0;
    const ex = exApi.current;
    if (!ex || !dirty.current) return;
    if (saving.current) { timer.current = window.setTimeout(() => void save(), 400); return; }
    saving.current = true;
    dirty.current = false;
    setStatus("saving");
    const elements = ex.getSceneElements();
    const st = ex.getAppState();
    const files = ex.getFiles();
    try {
      // Сначала новые картинки, потом сцена.
      for (const f of Object.values(files)) {
        if (uploaded.current.has(f.id) || !elements.some((e) => e.type === "image" && (e as { fileId?: string }).fileId === f.id)) continue;
        await api(`/api/boards/${id}/files`, { body: { id: f.id, mimeType: f.mimeType, dataURL: f.dataURL } });
        uploaded.current.add(f.id);
      }
      const r = await api<{ version: number }>(`/api/boards/${id}`, {
        method: "PATCH", keepalive: opts.keepalive,
        body: { scene: { elements, appState: { viewBackgroundColor: st.viewBackgroundColor, gridModeEnabled: st.gridModeEnabled } }, version: version.current, force: opts.force },
      });
      version.current = r.version;
      savedSceneVersion.current = getSceneVersion(elements);
      wsRef.current.patchItem("board", id, { updatedAt: new Date().toISOString() });
      setStatus(dirty.current ? "dirty" : "saved");
      setMsg((m) => (m?.err ? null : m));
    } catch (e) {
      const er = e as ApiError;
      dirty.current = true;
      if (er.status === 409) {
        setStatus("error");
        setMsg({
          text: "Доску изменили на другом устройстве.", err: true,
          actions: [
            { label: "Загрузить ту версию", run: () => location.reload() },
            { label: "Оставить мою", run: () => { setMsg(null); void save({ force: true }); } },
          ],
        });
      } else if (er.status === 413) {
        setStatus("error"); setMsg({ text: er.message, err: true });
      } else {
        setStatus("error"); setMsg({ text: er.message || "Не сохранилось — повторю через 5 секунд", err: true });
        timer.current = window.setTimeout(() => void save(), 5000);
      }
    } finally { saving.current = false; }
  }, [id]);

  const onChange = useCallback((elements: readonly ExcalidrawElement[], st: AppState, files: BinaryFiles) => {
    // Доска на скрытой вкладке (телефон) имеет нулевой размер: вписывать и запоминать вид рано.
    const hidden = st.width < 50 || st.height < 50;
    if (needFit.current && !hidden) {
      needFit.current = false;
      setTimeout(() => exApi.current?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.8, animate: false }), 0);
    }
    const v = getSceneVersion(elements);
    const hasNewFile = Object.keys(files).some((k) => !uploaded.current.has(k));
    if (savedSceneVersion.current === -1) { savedSceneVersion.current = v; if (!dirty.current) return; }
    if (v !== savedSceneVersion.current || hasNewFile || dirty.current) {
      if (v !== savedSceneVersion.current || hasNewFile) dirty.current = true;
      // Откладываем сохранение только на новую правку: onChange зовётся и при наведении, и при перерисовке.
      const changeKey = `${v}:${Object.keys(files).length}`;
      if (dirty.current && (changeKey !== lastChange.current || !timer.current)) {
        lastChange.current = changeKey;
        setStatus("dirty");
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => { timer.current = 0; void save(); }, 1000);
      }
    }
    // Разделы: подложки догоняют рамки, безымянные получают название.
    const syncKey = `${v}:${st.newElement?.id ?? ""}`;
    if (syncKey !== lastSync.current) {
      lastSync.current = syncKey;
      queueMicrotask(() => {
        const ex = exApi.current;
        if (!ex) return;
        const fix = syncSections(ex.getSceneElementsIncludingDeleted(), ex.getAppState().newElement?.id ?? null);
        if (fix) ex.updateScene({ elements: fix, captureUpdate: CaptureUpdateAction.NEVER });
      });
    }
    setTool((t) => (t === st.activeTool.type ? t : st.activeTool.type));
    // Панели над выделением перерисовываем, только когда что-то видимое для них поменялось,
    // иначе перерисовка доски снова вызовет onChange — и так по кругу.
    const sel = Object.keys(st.selectedElementIds).filter((k) => st.selectedElementIds[k]).join(",");
    const uiKey = [v, sel, st.scrollX, st.scrollY, st.zoom.value, st.width, st.height, st.activeTool.type, st.editingTextElement?.id,
      st.newElement?.id, st.selectedElementsAreBeingDragged, st.isResizing, st.isRotating, st.multiElement?.id].join("|");
    if (uiKey !== lastUi.current) {
      lastUi.current = uiKey;
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => setTick((x) => (x + 1) % 1e6));
    }
    // Вид (масштаб и место) помним на этом устройстве.
    if (!hidden) try { localStorage.setItem(VIEW_KEY(id), JSON.stringify({ scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom.value })); } catch {}
  }, [id, save]);

  useEffect(() => {
    const before = () => void save({ keepalive: true });
    addEventListener("pagehide", before);
    return () => { removeEventListener("pagehide", before); void save({ keepalive: true }); };
  }, [save]);

  // ─── Добавление элементов ───
  function center(): { x: number; y: number } {
    const st = exApi.current!.getAppState();
    return { x: st.width / 2 / st.zoom.value - st.scrollX, y: st.height / 2 / st.zoom.value - st.scrollY };
  }
  function addElements(els: ExcalidrawElement[], select = true) {
    const ex = exApi.current!;
    ex.updateScene({
      elements: [...ex.getSceneElementsIncludingDeleted(), ...els],
      appState: select ? { selectedElementIds: Object.fromEntries(els.filter((e) => !("containerId" in e && e.containerId)).map((e) => [e.id, true])) } as never : undefined,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }
  const addNoteCard = useCallback((noteId: string, at?: { x: number; y: number }) => {
    const ex = exApi.current;
    if (!ex) return;
    const p = at ?? center();
    const [rect] = convertToExcalidrawElements([{ type: "rectangle", x: p.x - 140, y: p.y - 90, width: 280, height: 180 } as never]) as ExcalidrawElement[];
    const card = { ...rect, type: "embeddable", link: noteUrl(noteId), backgroundColor: "transparent", strokeColor: "transparent", strokeWidth: 0, roughness: 0, roundness: { type: 3 }, fillStyle: "solid" } as unknown as ExcalidrawElement;
    requestCards([noteId], true);
    addElements([card]);
    wsRef.current.toast("Заметка на доске");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!data) return;
    ws.registerBoardApi((nid) => addNoteCard(nid));
    return () => ws.registerBoardApi(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, addNoteCard]);

  // Перетаскивание заметки из списка на доску.
  function onDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes(DND_NOTE)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; }
  }
  function onDrop(e: React.DragEvent) {
    const nid = e.dataTransfer.getData(DND_NOTE);
    if (!nid || !exApi.current) return;
    e.preventDefault(); e.stopPropagation();
    const st = exApi.current.getAppState();
    const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, st);
    addNoteCard(nid, p);
  }

  async function rename(t: string) {
    const v = t.trim();
    if (!v || v === data?.board.title) { setTitle(data?.board.title ?? ""); return; }
    try { await api(`/api/boards/${id}`, { method: "PATCH", body: { title: v } }); ws.patchItem("board", id, { title: v }); data!.board.title = v; }
    catch (e) { ws.toast((e as Error).message); setTitle(data!.board.title); }
  }

  // ─── Инструменты ───
  function pickTool(t: Tool) {
    const ex = exApi.current;
    if (!ex) return;
    if (t === "sticky") { setPlacing((v) => !v); ex.setActiveTool({ type: "selection" }); return; }
    setPlacing(false);
    if (t === "note") { setNotePicker(true); return; }
    ex.setActiveTool((t === "image" ? { type: "image", insertOnCanvasDirectly: true } : { type: t }) as never);
  }
  function chooseStickyColor(c: string) {
    setStickyColor(c);
    try { localStorage.setItem("mo-sticky", c); } catch {}
  }
  function toggleSections(v: boolean) {
    setShowSections(v);
    try { localStorage.setItem("mo-sections", v ? "1" : "0"); } catch {}
  }
  // N — стикер, Esc — отменить размещение.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ex = exApi.current;
      if (!ex || !hostRef.current?.isConnected || hostRef.current.offsetWidth === 0) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable=true], .cm-editor") || ex.getAppState().editingTextElement) return;
      if (e.key === "Escape" && placing) { setPlacing(false); return; }
      if ((e.key === "n" || e.key === "т") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (!t.closest(".board-host") && t !== document.body) return;
        e.preventDefault(); setPlacing(true); ex.setActiveTool({ type: "selection" });
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [placing]);
  const sectionsCount = exApi.current ? listSections(exApi.current.getSceneElements()).length : 0;

  // Вставка шаблона в середину экрана; разделы шаблона — после имеющихся.
  function insertTemplate(tid: TemplateId) {
    setTplOpen(false);
    const ex = exApi.current;
    const t = TEMPLATES.find((x) => x.id === tid);
    if (!ex || !t) return;
    const have = listSections(ex.getSceneElements());
    const maxOrder = have.reduce((m, s) => Math.max(m, Number((s.customData as { order?: number } | undefined)?.order) || 0), have.length);
    const els = convertToExcalidrawElements(t.build(maxOrder + 1) as never, { regenerateIds: true }) as ExcalidrawElement[];
    const live = els.filter((e) => !e.isDeleted);
    const minX = Math.min(...live.map((e) => e.x)), minY = Math.min(...live.map((e) => e.y));
    const maxX = Math.max(...live.map((e) => e.x + e.width)), maxY = Math.max(...live.map((e) => e.y + e.height));
    // В середину экрана; если там уже что-то лежит — справа от всего содержимого.
    const c = center();
    let dx = Math.round(c.x - (minX + maxX) / 2), dy = Math.round(c.y - (minY + maxY) / 2);
    const old = ex.getSceneElements();
    const hit = old.some((e) => e.x < maxX + dx + 40 && e.x + e.width > minX + dx - 40 && e.y < maxY + dy + 40 && e.y + e.height > minY + dy - 40);
    if (hit) {
      dx = Math.round(Math.max(...old.map((e) => e.x + e.width)) + 160 - minX);
      dy = Math.round(Math.min(...old.map((e) => e.y)) - minY);
    }
    const moved = els.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })) as ExcalidrawElement[];
    ex.setActiveTool({ type: "selection" });
    ex.updateScene({ elements: [...ex.getSceneElementsIncludingDeleted(), ...moved], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    ex.scrollToContent(moved, { fitToViewport: true, viewportZoomFactor: 0.85, animate: !reduce, duration: 350 });
    ws.toast(`Шаблон «${t.name}» на доске`);
  }

  // ─── Показ по разделам ───
  function startShow() {
    const ex = exApi.current;
    if (!ex) return;
    const list = listSections(ex.getSceneElements());
    if (!list.length) { ws.toast("Для показа нужны разделы — добавьте их в «Разделах»"); toggleSections(true); return; }
    const st = ex.getAppState();
    showFrom.current = { scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom.value };
    const selected = list.findIndex((s) => st.selectedElementIds[s.id]);
    ex.updateScene({ appState: { selectedElementIds: {} } as never });
    setPlacing(false);
    setShow(Math.max(0, selected));
    hostRef.current?.requestFullscreen?.().catch(() => {});
  }
  const endShow = useCallback(() => {
    setShow(null);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    const ex = exApi.current, v = showFrom.current;
    if (ex && v) setTimeout(() => ex.updateScene({ appState: { scrollX: v.scrollX, scrollY: v.scrollY, zoom: { value: v.zoom } } as never }), 60);
  }, []);
  const fitShow = useCallback((i: number, animate = true) => {
    const ex = exApi.current;
    const s = ex && listSections(ex.getSceneElements())[i];
    if (!ex || !s) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    ex.scrollToContent(s, { fitToViewport: true, viewportZoomFactor: 0.9, animate: animate && !reduce, duration: 450 });
  }, []);
  useEffect(() => {
    if (show === null) return;
    // После перехода в полный экран размер меняется — вписываем ещё раз.
    fitShow(show);
    const t = setTimeout(() => fitShow(show, false), 320);
    const onResize = () => setTimeout(() => fitShow(show, false), 80);
    addEventListener("resize", onResize);
    return () => { clearTimeout(t); removeEventListener("resize", onResize); };
  }, [show, fitShow]);
  useEffect(() => {
    if (show === null) return;
    const total = () => (exApi.current ? listSections(exApi.current.getSceneElements()).length : 0);
    const go = (d: number | "first" | "last") => setShow((i) => {
      const n = total();
      if (i === null || !n) return i;
      return d === "first" ? 0 : d === "last" ? n - 1 : Math.min(n - 1, Math.max(0, i + d));
    });
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(k)) go(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(k)) go(-1);
      else if (k === "Home") go("first");
      else if (k === "End") go("last");
      else if (k === "Escape") endShow();
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    // Выход из полного экрана системной кнопкой или Esc браузера — тоже конец показа.
    let wasFull = false;
    const onFs = () => { if (document.fullscreenElement) wasFull = true; else if (wasFull) endShow(); };
    // Свайп на телефоне.
    let sx = 0, sy = 0, st = 0;
    const down = (e: PointerEvent) => { if (e.pointerType === "touch") { sx = e.clientX; sy = e.clientY; st = Date.now(); } };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || Date.now() - st > 600) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    };
    const host = hostRef.current;
    addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onFs);
    host?.addEventListener("pointerdown", down, true);
    host?.addEventListener("pointerup", up, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      document.removeEventListener("fullscreenchange", onFs);
      host?.removeEventListener("pointerdown", down, true);
      host?.removeEventListener("pointerup", up, true);
    };
  }, [show !== null, endShow]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div className="empty-state"><h2>Доска не открылась</h2><p>{err}</p><button className="btn" onClick={() => location.reload()}>Повторить</button></div>;

  const savedView = (() => { try { return JSON.parse(localStorage.getItem(VIEW_KEY(id)) ?? "null"); } catch { return null; } })();
  const statusLabel = status === "saving" ? "Сохраняю…" : status === "dirty" ? "Есть изменения" : status === "saved" ? "Сохранено" : status === "error" ? "Не сохранено" : "";

  return (
    <>
      <div className="pane-bar">
        <input className="tree-rename" style={{ flex: 1, border: 0, background: "transparent", fontWeight: 600, height: 30, fontSize: 14 }} value={title} aria-label="Название доски" maxLength={200}
          onChange={(e) => setTitle(e.target.value)} onBlur={(e) => void rename(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setTitle(data?.board.title ?? ""); e.currentTarget.blur(); } }} />
        <span className={"status" + (status === "error" ? " err" : "")} aria-live="polite">{statusLabel}</span>
        <button className="btn sm ghost sec-toggle" onClick={startShow} title="Показать доску по разделам, как слайды">
          <I.IPlay width={15} height={15} />Показ
        </button>
        <button className="btn sm ghost sec-toggle" aria-pressed={showSections} onClick={() => toggleSections(!showSections)} title="Список разделов доски">
          <IList width={16} height={16} />Разделы{sectionsCount ? <span className="count">{sectionsCount}</span> : null}
        </button>
        <button className="icon-btn" onClick={() => setModal("history")} title="История версий" aria-label="История версий"><I.IHistory /></button>
        <button className="icon-btn" onClick={() => setModal("share")} title="Поделиться ссылкой для просмотра" aria-label="Поделиться"><I.IShare /></button>
        <button className="icon-btn" onClick={() => void ws.remove("board", id, title)} title="В корзину" aria-label="Доску в корзину"><I.ITrash /></button>
        <button className="icon-btn" onClick={ws.closeBoard} title="Закрыть доску" aria-label="Закрыть доску"><I.IClose /></button>
      </div>
      {modal === "history" && <HistoryDialog kind="board" id={id} title={title} flush={() => save()} onClose={() => setModal(null)} />}
      {modal === "share" && <ShareDialog kind="board" id={id} title={title} what="доску" onClose={() => setModal(null)} />}
      <div className={"board-stage" + (show !== null ? " presenting" : "")} ref={hostRef} onDragOverCapture={onDragOver} onDropCapture={onDrop}>
        {!data ? <div className="empty-state">Открываю доску…</div> : (
          <div className={"board-host" + (styleOpen ? " show-style" : "")}>
            <Excalidraw
              excalidrawAPI={(a) => {
                exApi.current = a;
                setTimeout(() => setReady(true), 0);
                if (process.env.NODE_ENV === "development") (window as unknown as { __ex: unknown }).__ex = a;
                // Первый раз на этом устройстве — вписать всё содержимое в экран (после монтирования, в onChange).
                needFit.current = !savedView && data.board.scene.elements.length > 0;
              }}
              initialData={{
                elements: data.board.scene.elements,
                appState: {
                  // Тёмную тему Excalidraw рисует сам, инвертируя холст, поэтому фон всегда «бумажный».
                  // Старые доски могли сохранить тёмный фон — он в светлой теме прятал текст.
                  viewBackgroundColor: ((bg) => (!bg || bg === "#15181F" ? "#F5F6F8" : bg))(data.board.scene.appState?.viewBackgroundColor as string | undefined),
                  gridModeEnabled: Boolean(data.board.scene.appState?.gridModeEnabled),
                  currentItemRoughness: 0, currentItemFontFamily: 2, currentItemStrokeColor: "#1D222B",
                  ...(savedView ? { scrollX: savedView.scrollX, scrollY: savedView.scrollY, zoom: { value: savedView.zoom } } : {}),
                } as never,
                files: Object.fromEntries(data.files.map((f) => [f.id, { id: f.id, mimeType: f.mimeType, dataURL: f.dataURL, created: new Date(f.created).getTime() }])) as never,
                scrollToContent: !savedView,
              }}
              onChange={onChange}
              theme={theme}
              langCode="ru-RU"
              name={title}
              validateEmbeddable={(link) => (link.startsWith(NOTE_URL_PREFIX) ? true : undefined)}
              renderEmbeddable={(el) => {
                const nid = noteIdFromUrl(el.link);
                return nid ? <NoteCard noteId={nid} onOpen={(x) => wsRef.current.openNote(x)} /> : null;
              }}
              UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false }, tools: { image: true } }}
              aiEnabled={false}
              viewModeEnabled={show !== null}
              zenModeEnabled={show !== null}
            >
              <MainMenu>
                <MainMenu.DefaultItems.SaveAsImage />
                <MainMenu.DefaultItems.Export />
                <MainMenu.DefaultItems.SearchMenu />
                <MainMenu.DefaultItems.ClearCanvas />
                <MainMenu.Separator />
                <MainMenu.DefaultItems.ChangeCanvasBackground />
                <MainMenu.DefaultItems.Help />
              </MainMenu>
            </Excalidraw>
          </div>
        )}
        {data && ready && exApi.current && show !== null && (() => {
          const ex = exApi.current;
          const st = ex.getAppState();
          const list = listSections(ex.getSceneElements());
          const s = list[Math.min(show, list.length - 1)];
          if (!s) return null;
          const z = st.zoom.value;
          const i = list.indexOf(s);
          return <>
            {/* Всё вокруг текущего раздела приглушаем */}
            <div className="show-mask" aria-hidden style={{ left: (s.x + st.scrollX) * z, top: (s.y + st.scrollY) * z, width: s.width * z, height: s.height * z }} />
            <div className="show-bar" role="toolbar" aria-label="Показ по разделам">
              <button onClick={() => setShow(Math.max(0, i - 1))} disabled={i === 0} aria-label="Предыдущий раздел" title="Назад (←)"><I.ILeftArrow width={18} height={18} /></button>
              <span aria-live="polite"><b>{i + 1}</b> из {list.length} · {s.name?.trim() || `Раздел ${i + 1}`}</span>
              <button onClick={() => setShow(Math.min(list.length - 1, i + 1))} disabled={i === list.length - 1} aria-label="Следующий раздел" title="Дальше (→ или пробел)"><I.IRightArrow width={18} height={18} /></button>
              <button className="exit" onClick={endShow} title="Выйти (Esc)">Выйти</button>
            </div>
          </>;
        })()}
        {data && ready && exApi.current && show === null && (() => {
          const ex = exApi.current;
          const ctx = { ex, host: hostRef.current };
          const st = ex.getAppState();
          const sel = selectionOf(ex);
          return <>
            <Toolbar active={placing ? "sticky" : tool} onTool={pickTool} stickyColor={stickyColor} onStickyColor={chooseStickyColor}
              onUndo={() => runAction(ex, hostRef.current, "undo")} onRedo={() => runAction(ex, hostRef.current, "redo")}
              onSearch={() => runAction(ex, hostRef.current, "searchMenu")}
              onExport={() => ex.updateScene({ appState: { openDialog: { name: "imageExport" } } as never })}
              onTemplate={() => { setPlacing(false); setTplOpen(true); }} />
            {placing && (
              <div className="place-layer" aria-hidden onClick={(e) => {
                const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, ex.getAppState());
                setPlacing(false);
                placeSticky(ctx, p, stickyColor, sectionAt(ex, p));
              }} />
            )}
            <div className="sel-layer">
              <PlusHandles ctx={ctx} st={st} sel={sel} />
              <ContextBar ctx={ctx} st={st} sel={sel} onOpenNote={(nid) => ws.openNote(nid)} styleOpen={styleOpen}
                onToggleStyle={() => setStyleOpen((v) => !v)} onSticky={chooseStickyColor} />
            </div>
            {showSections && <SectionsPanel ctx={ctx} els={ex.getSceneElements()} onClose={() => toggleSections(false)} />}
          </>;
        })()}
        {msg && (
          <div className={"board-msg" + (msg.err ? " err" : "")} role="status">
            {msg.text}
            {msg.actions?.map((a) => <button key={a.label} className="btn sm" onClick={a.run}>{a.label}</button>)}
            {!msg.actions && <button className="icon-btn" aria-label="Скрыть" onClick={() => setMsg(null)}><I.IClose /></button>}
          </div>
        )}
      </div>
      {tplOpen && <TemplateDialog insert onClose={() => setTplOpen(false)} onPick={(tid) => insertTemplate(tid)} />}
      {notePicker && <NotePicker onClose={() => setNotePicker(false)} onPick={(nid) => { setNotePicker(false); addNoteCard(nid); }} />}
    </>
  );
}

function NotePicker({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  const { tree } = useWs();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const list = tree.notes.filter((n) => n.title.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 50);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Какую заметку положить на доску" onClick={(e) => e.stopPropagation()}>
        <input autoFocus placeholder="Какую заметку положить на доску?" value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, list.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            if (e.key === "Enter" && list[sel]) onPick(list[sel].id);
          }} />
        <ul role="listbox">
          {list.map((n, i) => (
            <li key={n.id}><button role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => onPick(n.id)}><I.INote /><span className="t">{n.title}</span></button></li>
          ))}
          {!list.length && <li className="none">Нет такой заметки</li>}
        </ul>
      </div>
    </div>
  );
}
