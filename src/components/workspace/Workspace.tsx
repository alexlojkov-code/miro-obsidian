"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { api, ApiError, type ItemT, type NoteT, type Tree } from "./api";
import { Sidebar } from "./Sidebar";
import { NoteEditor } from "./NoteEditor";
import { Palette } from "./Palette";
import { TrashPage, TagsPage } from "./Pages";
import { TemplateDialog } from "./TemplateDialog";
import { NewBaseDialog } from "./Base";
import { ImportDialog } from "./ImportDialog";
import { authClient } from "@/lib/auth-client";
import { dailyTitle, normTitle } from "@/lib/md";
import type { TemplateId } from "@/lib/templates";
import * as I from "./icons";

const Board = dynamic(() => import("./Board").then((m) => m.Board), { ssr: false, loading: () => <div className="empty-state">Открываю доску…</div> });
const Base = dynamic(() => import("./Base").then((m) => m.Base), { ssr: false, loading: () => <div className="empty-state">Открываю базу…</div> });
const GraphView = dynamic(() => import("./GraphView").then((m) => m.GraphView), { ssr: false });

export type Page = "graph" | "trash" | "tags";
type View = { note: string | null; board: string | null; page: Page | null };
type Toast = { text: string; action?: { label: string; run: () => void } } | null;

type Ctx = {
  tree: Tree;
  view: View;
  refresh: () => Promise<void>;
  patchItem: (kind: "note" | "board", id: string, patch: Partial<ItemT>) => void;
  openNote: (id: string) => void;
  openBoard: (id: string) => void;
  openPage: (p: Page | null) => void;
  closeNote: () => void;
  closeBoard: () => void;
  resolveAndOpen: (title: string) => Promise<void>;
  newNote: (opts?: { folderId?: string | null; title?: string; content?: string }) => Promise<NoteT | null>;
  newBoard: (opts?: { folderId?: string | null }) => void;
  newBase: (opts?: { folderId?: string | null }) => void;
  newFolder: (parentId?: string | null) => Promise<string | null>;
  openDaily: () => Promise<void>;
  remove: (kind: "note" | "board", id: string, title: string) => Promise<void>;
  toast: (text: string, action?: { label: string; run: () => void }) => void;
  /** Перечитать открытый документ с сервера (после возврата версии). */
  reloadDoc: (kind: "note" | "board") => void;
  openPalette: (q?: string) => void;
  /** Положить заметку карточкой на открытую доску (если доска открыта). */
  addNoteToBoard: (noteId: string) => void;
  registerBoardApi: (fn: ((noteId: string) => void) | null) => void;
  isMobile: boolean;
};

const WsContext = createContext<Ctx | null>(null);
export const useWs = () => {
  const c = useContext(WsContext);
  if (!c) throw new Error("useWs вне Workspace");
  return c;
};

function readUrl(): View {
  const p = new URLSearchParams(location.search);
  const page = p.get("p");
  return { note: p.get("n"), board: p.get("b"), page: page === "graph" || page === "trash" || page === "tags" ? page : null };
}
function writeUrl(v: View, push: boolean) {
  const p = new URLSearchParams();
  if (v.note) p.set("n", v.note);
  if (v.board) p.set("b", v.board);
  if (v.page) p.set("p", v.page);
  const url = "/app" + (p.toString() ? "?" + p : "");
  if (url === location.pathname + location.search) return;
  if (push) history.pushState(null, "", url); else history.replaceState(null, "", url);
}

export function Workspace({ user }: { user: { name: string; email: string } }) {
  const [tree, setTree] = useState<Tree>({ folders: [], notes: [], boards: [] });
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>({ note: null, board: null, page: null });
  const [mtab, setMtab] = useState<"note" | "board">("note");
  const [sideOpen, setSideOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [palette, setPalette] = useState<{ q: string } | null>(null);
  const [tplFor, setTplFor] = useState<{ folderId: string | null } | null>(null);
  const [baseFor, setBaseFor] = useState<{ folderId: string | null } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [toastState, setToast] = useState<Toast>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(false);
  menuRef.current = menu;
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [splitPct, setSplitPct] = useState(42);
  const [ready, setReady] = useState(false);
  const boardApi = useRef<((noteId: string) => void) | null>(null);
  const toastTimer = useRef<number>(0);

  const toast = useCallback((text: string, action?: { label: string; run: () => void }) => {
    setToast({ text, action });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), action ? 6000 : 3500);
  }, []);

  const refresh = useCallback(async () => {
    try { setTree(await api<Tree>("/api/tree")); setLoaded(true); }
    catch (e) { toast((e as Error).message); }
  }, [toast]);

  // Старт: адрес, тема, размеры экрана, дерево.
  useEffect(() => {
    const v0 = readUrl();
    setView(v0);
    if (v0.board && !v0.note) setMtab("board"); // открыта только доска или база — на телефоне показываем её
    setTheme((document.documentElement.dataset.theme as "light" | "dark") ?? "light");
    const s = Number(localStorage.getItem("mo-split"));
    if (s >= 20 && s <= 80) setSplitPct(s);
    const mqM = matchMedia("(max-width: 767px)"), mqN = matchMedia("(max-width: 1023px)");
    const onMq = () => { setIsMobile(mqM.matches); setIsNarrow(mqN.matches); if (mqN.matches) setSideOpen(false); };
    onMq();
    if (!mqN.matches) setSideOpen(localStorage.getItem("mo-side") !== "0");
    mqM.addEventListener("change", onMq); mqN.addEventListener("change", onMq);
    const onPop = () => setView(readUrl());
    addEventListener("popstate", onPop);
    void refresh();
    requestAnimationFrame(() => setReady(true));
    return () => { mqM.removeEventListener("change", onMq); mqN.removeEventListener("change", onMq); removeEventListener("popstate", onPop); };
  }, [refresh]);

  // Первый вход без открытого: показать первую заметку.
  useEffect(() => {
    if (!loaded) return;
    setView((v) => {
      if (v.note || v.board || v.page) return v;
      const first = tree.notes.find((n) => n.title === "Добро пожаловать") ?? [...tree.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      const board = !isNarrow ? tree.boards.find((b) => b.title === "Первая доска")?.id ?? null : null;
      return first ? { note: first.id, board: tree.notes.length <= 3 ? board : null, page: null } : v;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const viewRef = useRef(view);
  viewRef.current = view;
  const go = useCallback((next: (v: View) => View, push = true) => {
    const n = next(viewRef.current);
    viewRef.current = n;
    setView(n);
    writeUrl(n, push);
    if (isNarrow) setSideOpen(false);
  }, [isNarrow]);

  const openNote = useCallback((id: string) => { go((v) => ({ ...v, note: id, page: null })); setMtab("note"); }, [go]);
  const openBoard = useCallback((id: string) => { go((v) => ({ ...v, board: id, page: null })); setMtab("board"); }, [go]);
  const openPage = useCallback((p: Page | null) => go((v) => ({ ...v, page: p })), [go]);
  const closeNote = useCallback(() => { go((v) => ({ ...v, note: null })); setMtab("board"); }, [go]);
  const closeBoard = useCallback(() => { go((v) => ({ ...v, board: null })); setMtab("note"); }, [go]);

  const patchItem = useCallback((kind: "note" | "board", id: string, patch: Partial<ItemT>) => {
    setTree((t) => ({ ...t, [kind === "note" ? "notes" : "boards"]: t[kind === "note" ? "notes" : "boards"].map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  }, []);

  const newNote = useCallback(async (opts: { folderId?: string | null; title?: string; content?: string } = {}) => {
    try {
      const r = await api<{ note: NoteT }>("/api/notes", { body: { title: opts.title ?? "Без названия", folderId: opts.folderId ?? null, content: opts.content } });
      await refresh();
      openNote(r.note.id);
      return r.note;
    } catch (e) { toast((e as Error).message); return null; }
  }, [refresh, openNote, toast]);

  const newBoard = useCallback((opts: { folderId?: string | null } = {}) => setTplFor({ folderId: opts.folderId ?? null }), []);

  const createBoardFromTemplate = useCallback(async (tpl: TemplateId, title: string) => {
    const folderId = tplFor?.folderId ?? null;
    setTplFor(null);
    try {
      const { TEMPLATES } = await import("@/lib/templates");
      const t = TEMPLATES.find((x) => x.id === tpl)!;
      const r = await api<{ board: { id: string } }>("/api/boards", { body: { title, folderId, scene: { elements: [], skeleton: t.build() } } });
      await refresh();
      openBoard(r.board.id);
    } catch (e) { toast((e as Error).message); }
  }, [tplFor, refresh, openBoard, toast]);

  const newBase = useCallback((opts: { folderId?: string | null } = {}) => setBaseFor({ folderId: opts.folderId ?? null }), []);

  const createBase = useCallback(async (title: string, from: import("@/lib/base").BaseTemplate | { folderId: string }) => {
    const folderId = typeof from === "object" ? from.folderId : baseFor?.folderId ?? null;
    setBaseFor(null);
    try {
      const { baseFromTemplate, baseFromNotes } = await import("@/lib/base");
      const base = typeof from === "object"
        ? baseFromNotes(tree.notes.filter((n) => n.folderId === from.folderId).sort((a, b) => a.title.localeCompare(b.title, "ru")))
        : baseFromTemplate(from);
      const r = await api<{ board: { id: string } }>("/api/boards", { body: { title, folderId, scene: { kind: "base", elements: [], base } } });
      await refresh();
      openBoard(r.board.id);
    } catch (e) { toast((e as Error).message); }
  }, [baseFor, tree.notes, refresh, openBoard, toast]);

  const newFolder = useCallback(async (parentId: string | null = null) => {
    try {
      const f = await api<{ id: string }>("/api/folders", { body: { name: "Новая папка", parentId } });
      await refresh();
      return f.id;
    } catch (e) { toast((e as Error).message); return null; }
  }, [refresh, toast]);

  const resolveAndOpen = useCallback(async (title: string) => {
    const hit = tree.notes.find((n) => normTitle(n.title) === normTitle(title));
    if (hit) return openNote(hit.id);
    try {
      const r = await api<{ id: string; created: boolean }>("/api/notes/resolve", { body: { title } });
      if (r.created) { await refresh(); toast(`Создана заметка «${title.trim()}»`); }
      openNote(r.id);
    } catch (e) { toast((e as Error).message); }
  }, [tree.notes, openNote, refresh, toast]);

  const openDaily = useCallback(() => resolveAndOpen(dailyTitle()), [resolveAndOpen]);

  const remove = useCallback(async (kind: "note" | "board", id: string, title: string) => {
    try {
      await api(`/api/${kind}s/${id}`, { method: "DELETE" });
      if (kind === "note" && view.note === id) closeNote();
      if (kind === "board" && view.board === id) closeBoard();
      await refresh();
      toast(`«${title}» в корзине`, {
        label: "Вернуть",
        run: async () => { await api("/api/trash", { body: { action: "restore", kind, id } }); await refresh(); },
      });
    } catch (e) { toast((e as Error).message); }
  }, [view, closeNote, closeBoard, refresh, toast]);

  const addNoteToBoard = useCallback((noteId: string) => {
    if (boardApi.current) { boardApi.current(noteId); if (isMobile) setMtab("board"); }
    else toast("Сначала откройте доску");
  }, [isMobile, toast]);
  const registerBoardApi = useCallback((fn: ((noteId: string) => void) | null) => { boardApi.current = fn; }, []);

  const toggleTheme = () => {
    const t = theme === "dark" ? "light" : "dark";
    setTheme(t);
    document.documentElement.dataset.theme = t;
    localStorage.setItem("mo-theme", t);
  };
  const toggleSide = useCallback(() => setSideOpen((o) => { if (!isNarrow) localStorage.setItem("mo-side", o ? "0" : "1"); return !o; }), [isNarrow]);

  // Горячие клавиши.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && menuRef.current) { setMenu(false); return; }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k" || (k === "p" && !e.shiftKey) || (k === "o" && !e.shiftKey)) { e.preventDefault(); setPalette({ q: "" }); }
      else if (k === "n" && !e.shiftKey && !e.altKey) { e.preventDefault(); void newNote(); }
      else if (k === "\\") { e.preventDefault(); toggleSide(); }
      else if (k === "f" && e.shiftKey) { e.preventDefault(); setPalette({ q: "" }); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [newNote, toggleSide]);

  // Перетаскивание границы между заметкой и доской.
  const mainRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const onSplitDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setDragging(true);
    const rect = mainRef.current!.getBoundingClientRect();
    let last = splitPct;
    const move = (ev: PointerEvent) => { last = Math.min(75, Math.max(22, ((ev.clientX - rect.left) / rect.width) * 100)); setSplitPct(last); };
    const up = () => { setDragging(false); localStorage.setItem("mo-split", String(Math.round(last))); removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };
  const onSplitKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      setSplitPct((p) => { const n = Math.min(75, Math.max(22, p + (e.key === "ArrowLeft" ? -3 : 3))); localStorage.setItem("mo-split", String(n)); return n; });
    }
  };

  const [rev, setRev] = useState({ note: 0, board: 0 });
  const reloadDoc = useCallback((kind: "note" | "board") => setRev((r) => ({ ...r, [kind]: r[kind] + 1 })), []);

  const ctx: Ctx = useMemo(() => ({
    tree, view, refresh, reloadDoc, patchItem, openNote, openBoard, openPage, closeNote, closeBoard, resolveAndOpen,
    newNote, newBoard, newBase, newFolder, openDaily, remove, toast, openPalette: (q = "") => setPalette({ q }),
    addNoteToBoard, registerBoardApi, isMobile,
  }), [tree, view, refresh, patchItem, openNote, openBoard, openPage, closeNote, closeBoard, resolveAndOpen, newNote, newBoard, newBase, newFolder, openDaily, remove, toast, addNoteToBoard, registerBoardApi, isMobile, reloadDoc]);

  const both = Boolean(view.note && view.board) && !view.page;
  // Заметка или доска удалены, а адрес на них ещё указывает — не показываем пустую панель.
  const noteExists = !loaded || !view.note || tree.notes.some((n) => n.id === view.note);
  const boardItem = view.board ? tree.boards.find((b) => b.id === view.board) : undefined;
  const boardExists = !loaded || !view.board || Boolean(boardItem);

  async function logout() {
    await authClient.signOut();
    location.href = "/login";
  }

  return (
    <WsContext.Provider value={ctx}>
      <div className={"ws" + (sideOpen ? "" : " side-closed") + (ready ? " ready" : "")}>
        <nav className="rail" aria-label="Разделы">
          <button className="icon-btn" aria-pressed={sideOpen} onClick={toggleSide} title="Список заметок и досок (⌘\)"><I.ISidebar /><span className="sr-only">Список</span></button>
          <button className="icon-btn" onClick={() => setPalette({ q: "" })} title="Поиск и команды (⌘K)"><I.ISearch /><span className="sr-only">Поиск</span></button>
          <button className="icon-btn" aria-pressed={view.page === "graph"} onClick={() => openPage(view.page === "graph" ? null : "graph")} title="Граф связей"><I.IGraph /><span className="sr-only">Граф</span></button>
          <button className="icon-btn" aria-pressed={view.page === "tags"} onClick={() => openPage(view.page === "tags" ? null : "tags")} title="Теги"><I.ITag /><span className="sr-only">Теги</span></button>
          <button className="icon-btn" onClick={() => void openDaily()} title="Заметка на сегодня"><I.ICalendar /><span className="sr-only">Сегодня</span></button>
          <div className="spacer" />
          <button className="icon-btn" aria-pressed={view.page === "trash"} onClick={() => openPage(view.page === "trash" ? null : "trash")} title="Корзина"><I.ITrash /><span className="sr-only">Корзина</span></button>
          <button className="icon-btn" onClick={toggleTheme} title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}>{theme === "dark" ? <I.ISun /> : <I.IMoon />}<span className="sr-only">Тема</span></button>
          <button className="icon-btn" aria-expanded={menu} onClick={() => setMenu((m) => !m)} title="Аккаунт и данные"><I.IMore /><span className="sr-only">Ещё</span></button>
        </nav>

        <Sidebar loaded={loaded} onClose={() => setSideOpen(false)} onImport={() => setImportOpen(true)} onMenu={() => setMenu(true)} userName={user.name} />
        {isNarrow && sideOpen && <div className="side-scrim" onClick={() => setSideOpen(false)} />}

        <div className="main" ref={mainRef} data-mtab={mtab}>
          {view.page === "graph" ? <div className="pane graph"><GraphView /></div>
            : view.page === "trash" ? <TrashPage />
            : view.page === "tags" ? <TagsPage />
            : !view.note && !view.board ? <EmptyMain loaded={loaded} />
            : <>
              {view.note && (
                <section className="pane note" style={both && !isMobile ? { width: `${splitPct}%`, flex: "none" } : { flex: 1 }} aria-label="Заметка">
                  {noteExists ? <NoteEditor key={view.note + ":" + rev.note} id={view.note} /> : <Gone kind="note" onClose={closeNote} />}
                </section>
              )}
              {both && <div className={"split" + (dragging ? " drag" : "")} role="separator" aria-orientation="vertical" aria-label="Граница между заметкой и доской" aria-valuenow={Math.round(splitPct)} tabIndex={0} onPointerDown={onSplitDown} onKeyDown={onSplitKey} />}
              {view.board && (
                <section className={"pane board" + (boardItem?.isBase ? " base" : "")} aria-label={boardItem?.isBase ? "База" : "Доска"}>
                  {/* Пока список не загружен, не знаем, база это или холст, — ничего не открываем. */}
                  {!loaded ? <div className="empty-state">Открываю…</div>
                    : !boardExists ? <Gone kind="board" onClose={closeBoard} />
                    : boardItem?.isBase ? <Base key={view.board + ":" + rev.board} id={view.board} />
                    : <Board key={view.board + ":" + rev.board} id={view.board} theme={theme} />}
                </section>
              )}
            </>}
        </div>

        {isMobile && (
          <nav className="mnav" aria-label="Навигация">
            <button onClick={() => setSideOpen(true)}><I.IMenu />Список</button>
            <button aria-current={!view.page && mtab === "note"} disabled={!view.note} onClick={() => { openPage(null); setMtab("note"); }}><I.INote />Заметка</button>
            <button aria-current={!view.page && mtab === "board"} disabled={!view.board} onClick={() => { openPage(null); setMtab("board"); }}>{boardItem?.isBase ? <><I.IBase />База</> : <><I.IBoard />Доска</>}</button>
            <button onClick={() => setPalette({ q: "" })}><I.ISearch />Поиск</button>
          </nav>
        )}
      </div>

      {menu && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 59 }} onClick={() => setMenu(false)} />
          <div className="menu" style={{ left: isMobile ? 12 : 58, bottom: isMobile ? 70 : 12 }} role="menu">
            <div className="label">{user.name} · {user.email}</div>
            <hr />
            <button role="menuitem" onClick={() => { setMenu(false); setImportOpen(true); }}><I.IUpload width={16} />Импорт из Obsidian и Excalidraw</button>
            <button role="menuitem" onClick={() => { setMenu(false); location.href = "/api/export"; }}><I.IDownload width={16} />Скачать всё (ZIP)</button>
            {isMobile && <button role="menuitem" onClick={() => { setMenu(false); openPage("graph"); }}><I.IGraph width={16} />Граф связей</button>}
            {isMobile && <button role="menuitem" onClick={() => { setMenu(false); openPage("tags"); }}><I.ITag width={16} />Теги</button>}
            {isMobile && <button role="menuitem" onClick={() => { setMenu(false); openPage("trash"); }}><I.ITrash width={16} />Корзина</button>}
            {isMobile && <button role="menuitem" onClick={() => { setMenu(false); toggleTheme(); }}>{theme === "dark" ? <I.ISun width={16} /> : <I.IMoon width={16} />}{theme === "dark" ? "Светлая тема" : "Тёмная тема"}</button>}
            <hr />
            <button role="menuitem" onClick={logout}><I.ILogout width={16} />Выйти</button>
          </div>
        </>
      )}

      {palette && <Palette initial={palette.q} onClose={() => setPalette(null)} onNewBoard={() => newBoard()} />}
      {tplFor && <TemplateDialog onClose={() => setTplFor(null)} onPick={createBoardFromTemplate} />}
      {baseFor && <NewBaseDialog onClose={() => setBaseFor(null)} onCreate={createBase} />}
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
      {toastState && (
        <div className="toast" role="status">
          {toastState.text}
          {toastState.action && <button onClick={() => { toastState.action!.run(); setToast(null); }}>{toastState.action.label}</button>}
        </div>
      )}
    </WsContext.Provider>
  );
}

function Gone({ kind, onClose }: { kind: "note" | "board"; onClose: () => void }) {
  return (
    <div className="empty-state">
      <h2>{kind === "note" ? "Заметки нет" : "Доски нет"}</h2>
      <p>Её удалили или переместили в корзину.</p>
      <button className="btn" onClick={onClose}>Закрыть</button>
    </div>
  );
}

function EmptyMain({ loaded }: { loaded: boolean }) {
  const ws = useWs();
  if (!loaded) return <div className="page"><div className="empty-state">Загружаю…</div></div>;
  return (
    <div className="page">
      <div className="empty-state" style={{ paddingTop: "18vh" }}>
        <h2>Ничего не открыто</h2>
        <p>Выберите заметку или доску в списке слева — или начните новую.</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          <button className="btn primary" onClick={() => void ws.newNote()}><I.IPlus width={16} />Новая заметка</button>
          <button className="btn" onClick={() => ws.newBoard()}><I.IBoard width={16} />Новая доска</button>
          <button className="btn" onClick={() => ws.newBase()}><I.IBase width={16} />Новая база</button>
          <button className="btn" onClick={() => void ws.openDaily()}><I.ICalendar width={16} />Сегодня</button>
        </div>
      </div>
    </div>
  );
}

export { ApiError };
