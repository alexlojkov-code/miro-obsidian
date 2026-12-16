"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { api, ApiError, type Backlinks, type NoteT } from "./api";
import { useWs } from "./Workspace";
import { createEditor } from "./cm";
import { renderNote, toggleTask } from "@/lib/render";
import { normTitle } from "@/lib/md";
import { ItemMenu } from "./Sidebar";
import * as I from "./icons";
import { HistoryDialog } from "./History";
import { ShareDialog } from "./Share";

type Status = "idle" | "dirty" | "saving" | "saved" | "error";

export function NoteEditor({ id }: { id: string }) {
  const ws = useWs();
  const [note, setNote] = useState<NoteT | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [backlinks, setBacklinks] = useState<Backlinks | null>(null);
  const [mode, setMode] = useState<"edit" | "read">("edit");
  const [status, setStatus] = useState<Status>("idle");
  const [statusText, setStatusText] = useState("");
  const [titleErr, setTitleErr] = useState("");
  const [conflict, setConflict] = useState<NoteT | null>(null);
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [modal, setModal] = useState<"history" | "share" | null>(null);

  const viewRef = useRef<EditorView | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ title?: string; content?: string }>({});
  const version = useRef(0);
  const timer = useRef<number>(0);
  const saving = useRef(false);
  const contentRef = useRef("");
  // Свежие названия и теги для подсказок, без пересоздания редактора.
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const tagsCache = useRef<string[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ note: NoteT; backlinks: Backlinks }>(`/api/notes/${id}`);
      setNote(r.note); setBacklinks(r.backlinks); setTitle(r.note.title); setContent(r.note.content);
      contentRef.current = r.note.content; version.current = r.note.version;
      return r.note;
    } catch (e) { setLoadErr((e as Error).message); return null; }
  }, [id]);

  useEffect(() => {
    setMode((localStorage.getItem("mo-mode") as "edit" | "read") === "read" ? "read" : "edit");
    void load();
    api<{ tags: { tag: string }[] }>("/api/tags").then((r) => { tagsCache.current = r.tags.map((t) => t.tag); }).catch(() => {});
    const onRenamed = (e: Event) => { if ((e as CustomEvent).detail?.id === id) void api<{ note: NoteT }>(`/api/notes/${id}`).then((r) => { setTitle(r.note.title); version.current = r.note.version; }); };
    addEventListener("mo:note-renamed", onRenamed);
    return () => removeEventListener("mo:note-renamed", onRenamed);
  }, [id, load]);

  const flush = useCallback(async (opts: { keepalive?: boolean } = {}) => {
    clearTimeout(timer.current);
    if (saving.current) { timer.current = window.setTimeout(() => void flush(), 300); return; }
    const body = pending.current;
    if (body.title === undefined && body.content === undefined) return;
    pending.current = {};
    saving.current = true;
    setStatus("saving");
    try {
      const r = await api<{ note: NoteT; renamedIn: number }>(`/api/notes/${id}`, { method: "PATCH", body: { ...body, version: version.current }, keepalive: opts.keepalive });
      version.current = r.note.version;
      setTitleErr("");
      if (body.title !== undefined) {
        wsRef.current.patchItem("note", id, { title: r.note.title });
        if (r.renamedIn) wsRef.current.toast(`Ссылки обновлены в заметках: ${r.renamedIn}`);
      }
      wsRef.current.patchItem("note", id, { updatedAt: r.note.updatedAt });
      setStatus(pending.current.title !== undefined || pending.current.content !== undefined ? "dirty" : "saved");
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 && (err.data as { note?: NoteT })?.note) {
        pending.current = { ...body, ...pending.current };
        setConflict((err.data as { note: NoteT }).note);
        setStatus("error"); setStatusText("Есть изменения с другого устройства");
      } else if (err.status === 409 || err.status === 400) {
        // Название занято или пустое: текст сохраняем без него.
        setTitleErr(err.message);
        const { title: _t, ...rest } = body;
        void _t;
        pending.current = { ...rest, ...pending.current };
        setStatus("dirty");
        if (pending.current.content !== undefined) timer.current = window.setTimeout(() => void flush(), 50);
      } else {
        pending.current = { ...body, ...pending.current };
        setStatus("error"); setStatusText(err.message || "Не сохранилось");
        timer.current = window.setTimeout(() => void flush(), 5000);
      }
    } finally { saving.current = false; }
  }, [id]);

  const schedule = useCallback((patch: { title?: string; content?: string }) => {
    pending.current = { ...pending.current, ...patch };
    setStatus("dirty");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
  }, [flush]);

  // Сохранить перед уходом со страницы или закрытием панели.
  useEffect(() => {
    const before = () => { void flush({ keepalive: true }); };
    addEventListener("pagehide", before);
    return () => { removeEventListener("pagehide", before); void flush({ keepalive: true }); };
  }, [flush]);

  // Редактор создаётся один раз на заметку и прячется в режиме чтения (история правок сохраняется).
  useEffect(() => {
    if (!note || !hostRef.current || viewRef.current) return;
    viewRef.current = createEditor(hostRef.current, contentRef.current, {
      onChange: (doc) => { contentRef.current = doc; setContent(doc); schedule({ content: doc }); },
      onOpenLink: (t) => void wsRef.current.resolveAndOpen(t),
      onTag: (t) => wsRef.current.openPalette(t),
      titles: () => wsRef.current.tree.notes.map((n) => n.title).filter((t) => normTitle(t) !== normTitle(title)),
      tags: () => tagsCache.current,
    });
    return () => { viewRef.current?.destroy(); viewRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id]);

  function replaceContent(next: string) {
    contentRef.current = next;
    setContent(next);
    const v = viewRef.current;
    if (v) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: next } });
  }

  function setModeSaved(m: "edit" | "read") {
    setMode(m);
    localStorage.setItem("mo-mode", m);
    if (m === "edit") requestAnimationFrame(() => viewRef.current?.focus());
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") { e.preventDefault(); setModeSaved(mode === "edit" ? "read" : "edit"); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void flush(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // Высота поля названия — по тексту.
  useEffect(() => {
    const el = titleRef.current;
    if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; }
  }, [title, note]);

  const titleSet = useMemo(() => new Set(ws.tree.notes.map((n) => normTitle(n.title))), [ws.tree.notes]);
  const html = useMemo(() => (mode === "read" ? renderNote(content, (t) => titleSet.has(normTitle(t))) : ""), [mode, content, titleSet]);
  // Оглавление: заголовки вне блоков кода.
  const headings = useMemo(() => {
    const out: { line: number; level: number; text: string }[] = [];
    let fence = false;
    content.split("\n").forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
      const m = !fence && /^(#{1,6})[ \t]+(.+?)[ \t#]*$/.exec(l);
      if (m) out.push({ line: i + 1, level: m[1].length, text: m[2].replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/[*_`~]/g, "") });
    });
    return out;
  }, [content]);
  const minLevel = headings.reduce((m, h) => Math.min(m, h.level), 6);
  const [activeH, setActiveH] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tocLock = useRef(0);

  // Положение заголовка относительно области прокрутки — в обоих режимах.
  const headingTop = useCallback((i: number) => {
    const sc = scrollRef.current;
    if (!sc) return null;
    const base = sc.getBoundingClientRect().top;
    if (mode === "edit") {
      const v = viewRef.current;
      const h = headings[i];
      if (!v || !h || h.line > v.state.doc.lines) return null;
      return v.lineBlockAt(v.state.doc.line(h.line).from).top + v.documentTop - base;
    }
    const el = sc.querySelectorAll(".reading h1, .reading h2, .reading h3, .reading h4, .reading h5, .reading h6")[i];
    return el ? el.getBoundingClientRect().top - base : null;
  }, [headings, mode]);

  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc || headings.length < 3) return;
    const onScroll = () => {
      if (Date.now() < tocLock.current) return; // только что выбрали пункт — не перебиваем
      const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
      const line = atEnd ? sc.clientHeight * 0.75 : 96; // внизу страницы — последний видимый заголовок
      let a = -1;
      for (let i = 0; i < headings.length; i++) { const t = headingTop(i); if (t !== null && t <= line) a = i; }
      setActiveH(a);
    };
    onScroll();
    sc.addEventListener("scroll", onScroll, { passive: true });
    return () => sc.removeEventListener("scroll", onScroll);
  }, [headings, headingTop]);

  function goHeading(i: number) {
    const sc = scrollRef.current;
    const t = headingTop(i);
    if (!sc || t === null) return;
    setActiveH(i);
    tocLock.current = Date.now() + 900;
    sc.scrollTo({ top: sc.scrollTop + t - 20, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  // Превью ссылки при наведении (только где есть мышь).
  const [preview, setPreview] = useState<{ title: string; x: number; y: number; above: boolean; html: string; missing: boolean } | null>(null);
  const previewCache = useRef(new Map<string, string>());
  const hoverTimer = useRef(0);
  const hideTimer = useRef(0);
  const hoverEl = useRef<Element | null>(null);

  function onScrollOver(e: React.MouseEvent) {
    if (!matchMedia("(hover: hover)").matches) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>(".cm-wikilink, a.wikilink");
    if (!el || el === hoverEl.current) return;
    hoverEl.current = el;
    clearTimeout(hoverTimer.current); clearTimeout(hideTimer.current);
    const title = (el.dataset.wl ?? el.dataset.title ?? "").trim();
    if (!title) return;
    hoverTimer.current = window.setTimeout(async () => {
      const r = el.getBoundingClientRect();
      const above = r.bottom + 280 > innerHeight && r.top > 300;
      const pos = { x: Math.min(r.left, innerWidth - 372), y: above ? r.top - 8 : r.bottom + 8, above };
      const item = wsRef.current.tree.notes.find((n) => normTitle(n.title) === normTitle(title));
      if (!item) { setPreview({ title, ...pos, html: "", missing: true }); return; }
      let html = previewCache.current.get(item.id);
      if (html === undefined) {
        try {
          const res = await api<{ note: NoteT }>(`/api/notes/${item.id}`);
          // Начало заметки: первые строки, без длинного хвоста.
          let text = res.note.content.slice(0, 900);
          if (res.note.content.length > 900) text = text.slice(0, text.lastIndexOf("\n") > 300 ? text.lastIndexOf("\n") : 900);
          html = text.trim() ? renderNote(text, (t) => titleSet.has(normTitle(t))) : "";
          previewCache.current.set(item.id, html);
        } catch { return; }
      }
      if (hoverEl.current === el) setPreview({ title: item.title, ...pos, html, missing: false });
    }, 450);
  }
  function onScrollOut(e: React.MouseEvent) {
    const to = e.relatedTarget as HTMLElement | null;
    if (hoverEl.current && to && hoverEl.current.contains(to)) return;
    hoverEl.current = null;
    clearTimeout(hoverTimer.current);
    hideTimer.current = window.setTimeout(() => setPreview(null), 180);
  }
  useEffect(() => () => { clearTimeout(hoverTimer.current); clearTimeout(hideTimer.current); }, []);

  const folderPath = useMemo(() => {
    const it = ws.tree.notes.find((n) => n.id === id);
    const parts: string[] = [];
    let f = ws.tree.folders.find((x) => x.id === it?.folderId);
    for (let i = 0; f && i < 20; i++) { parts.unshift(f.name); f = ws.tree.folders.find((x) => x.id === f!.parentId); }
    return parts;
  }, [ws.tree, id]);
  const pinned = ws.tree.notes.find((n) => n.id === id)?.pinned ?? false;

  function onReadingClick(e: React.MouseEvent) {
    const el = e.target as HTMLElement;
    const a = el.closest<HTMLAnchorElement>("a.wikilink, a.tag");
    if (a) {
      e.preventDefault();
      if (a.dataset.title) void ws.resolveAndOpen(a.dataset.title);
      else if (a.dataset.tag) ws.openPalette(a.dataset.tag);
      return;
    }
    const box = el.closest<HTMLInputElement>("input[data-task]");
    if (box) {
      const next = toggleTask(contentRef.current, Number(box.dataset.task));
      replaceContent(next);
      schedule({ content: next });
    }
  }

  async function resolveConflict(keep: "mine" | "theirs") {
    const remote = conflict!;
    setConflict(null);
    version.current = remote.version;
    if (keep === "theirs") {
      pending.current = {};
      setTitle(remote.title);
      replaceContent(remote.content);
      setStatus("saved");
    } else {
      pending.current = { title: titleRef.current?.value, content: contentRef.current };
      await flush();
    }
  }

  const statusLabel = status === "saving" ? "Сохраняю…" : status === "dirty" ? "Есть изменения" : status === "saved" ? "Сохранено" : status === "error" ? statusText : "";

  if (loadErr) return <div className="empty-state"><h2>Заметка не открылась</h2><p>{loadErr}</p><button className="btn" onClick={() => { setLoadErr(""); void load(); }}>Повторить</button></div>;

  return (
    <>
      <div className="pane-bar">
        <div className="crumbs" title={[...folderPath, title].join(" / ")}>{folderPath.length ? folderPath.join(" / ") + " / " : ""}{title}</div>
        <span className={"status" + (status === "error" ? " err" : "")} aria-live="polite">{statusLabel}</span>
        <button className="icon-btn" onClick={() => setModeSaved(mode === "edit" ? "read" : "edit")} title={mode === "edit" ? "Режим чтения (⌘E)" : "Править (⌘E)"} aria-label={mode === "edit" ? "Режим чтения" : "Править"}>
          {mode === "edit" ? <I.IBook /> : <I.IPen />}
        </button>
        {ws.view.board && <button className="icon-btn" onClick={() => ws.addNoteToBoard(id)} title="Положить карточкой на доску" aria-label="Положить на доску"><I.ISticky /></button>}
        <button className="icon-btn" aria-expanded={!!menu} aria-label="Действия с заметкой" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: Math.min(r.right - 210, innerWidth - 230), y: r.bottom + 4 }); }}><I.IMore /></button>
        <button className="icon-btn" onClick={ws.closeNote} title="Закрыть заметку" aria-label="Закрыть заметку"><I.IClose /></button>
      </div>
      <div className="note-scroll" ref={scrollRef} onMouseOver={onScrollOver} onMouseOut={onScrollOut} onScroll={() => setPreview(null)}>
        {headings.length >= 3 && (
          <div className="toc-anchor">
            <nav className="toc" aria-label="Оглавление">
              <div className="toc-h">Содержание</div>
              {headings.map((h, i) => (
                <button key={h.line} className={i === activeH ? "on" : ""} aria-current={i === activeH ? "location" : undefined}
                  style={{ paddingLeft: 10 + (h.level - minLevel) * 12 }} onClick={() => goHeading(i)}>{h.text}</button>
              ))}
            </nav>
          </div>
        )}
        <div className="note-inner">
          {!note ? <div style={{ color: "var(--ink-4)", paddingTop: 20 }}>Открываю…</div> : <>
            {conflict && (
              <div className="conflict" role="alert">
                <span style={{ flex: 1, minWidth: 200 }}>Эту заметку изменили на другом устройстве. Какую версию оставить?</span>
                <button className="btn sm" onClick={() => void resolveConflict("theirs")}>С другого устройства</button>
                <button className="btn sm primary" onClick={() => void resolveConflict("mine")}>Мою</button>
              </div>
            )}
            <textarea ref={titleRef} className="note-title" rows={1} value={title} maxLength={200} placeholder="Название" aria-label="Название заметки"
              onChange={(e) => { const v = e.target.value.replace(/\n/g, " "); setTitle(v); if (v.trim()) schedule({ title: v }); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setModeSaved("edit"); viewRef.current?.focus(); } }} />
            {titleErr && <div className="title-error" role="alert">{titleErr}</div>}
            <div ref={hostRef} style={{ display: mode === "edit" ? "block" : "none" }} />
            {mode === "read" && (
              content.trim()
                ? <div className="reading" onClick={onReadingClick} dangerouslySetInnerHTML={{ __html: html }} />
                : <div className="reading" style={{ color: "var(--ink-4)" }}>Пустая заметка. <button className="btn ghost sm" onClick={() => setModeSaved("edit")}>Начать писать</button></div>
            )}
            <section className="backlinks" aria-label="Ссылаются сюда">
              <h2>Ссылаются сюда{backlinks ? `: ${backlinks.notes.length + backlinks.boards.length}` : ""}</h2>
              {backlinks && backlinks.notes.length + backlinks.boards.length === 0 && (
                <div className="empty">Пока никто. Напишите [[{title || "Название"}]] в другой заметке или положите эту на доску.</div>
              )}
              {backlinks?.notes.map((b) => (
                <button key={b.id} onClick={() => ws.openNote(b.id)}><b>{b.title}</b>{b.context && <small>{b.context}</small>}</button>
              ))}
              {backlinks?.boards.map((b) => (
                <button key={b.id} onClick={() => ws.openBoard(b.id)}><b>{b.title}</b><small>карточка на доске</small></button>
              ))}
            </section>
          </>}
        </div>
      </div>
      {preview && (
        <div className={"link-preview" + (preview.above ? " above" : "")} style={{ left: preview.x, top: preview.y }}
          onMouseEnter={() => clearTimeout(hideTimer.current)} onMouseLeave={() => { hideTimer.current = window.setTimeout(() => setPreview(null), 180); }}>
          <button className="lp-title" onClick={() => { setPreview(null); void ws.resolveAndOpen(preview.title); }}>{preview.title}</button>
          {preview.missing ? <p className="lp-empty">Такой заметки ещё нет. Щёлкните по ссылке, чтобы создать.</p>
            : preview.html ? <div className="reading lp-body" dangerouslySetInnerHTML={{ __html: preview.html }} />
            : <p className="lp-empty">Пустая заметка.</p>}
        </div>
      )}
      {menu && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 59 }} onClick={() => setMenu(null)} />
          <ItemMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
            { label: pinned ? "Открепить" : "Закрепить сверху", icon: <I.IPin />, run: async () => { setMenu(null); await api(`/api/notes/${id}`, { method: "PATCH", body: { pinned: !pinned } }); ws.patchItem("note", id, { pinned: !pinned }); } },
            { label: "История версий", icon: <I.IHistory />, run: () => { setMenu(null); setModal("history"); } },
            { label: "Поделиться ссылкой", icon: <I.IShare />, run: () => { setMenu(null); setModal("share"); } },
            { label: "Скопировать ссылку [[…]]", icon: <I.INote />, run: () => { setMenu(null); void navigator.clipboard?.writeText(`[[${title}]]`).then(() => ws.toast("Ссылка скопирована")); } },
            "-",
            { label: "В корзину", icon: <I.ITrash />, danger: true, run: () => { setMenu(null); void flush().then(() => ws.remove("note", id, title)); } },
          ]} />
        </>
      )}
      {modal === "history" && <HistoryDialog kind="note" id={id} title={title} flush={() => flush()} onClose={() => setModal(null)} />}
      {modal === "share" && <ShareDialog kind="note" id={id} title={title} what="заметку" onClose={() => setModal(null)} />}
    </>
  );
}
