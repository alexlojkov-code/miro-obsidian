"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";

type Row =
  | { kind: "note" | "board"; id: string; title: string; sub?: string }
  | { kind: "cmd"; id: string; title: string; icon: React.ReactNode; run: () => void; key?: string }
  | { kind: "create"; id: string; title: string };

const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/** ⌘K: быстрый переход по названию, поиск по тексту, теги (#тег) и команды. */
export function Palette({ initial, onClose, onNewBoard }: { initial: string; onClose: () => void; onNewBoard: () => void }) {
  const ws = useWs();
  const [q, setQ] = useState(initial);
  const [sel, setSel] = useState(0);
  const [full, setFull] = useState<{ notes: { id: string; title: string; snippet: string }[]; boards: { id: string; title: string }[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setFull(null); return; }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      api<typeof full>(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => { setFull(r); setLoading(false); })
        .catch(() => setLoading(false));
    }, 180);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const rows = useMemo<Row[]>(() => {
    const term = fold(q.trim());
    const cmds: Row[] = [
      { kind: "cmd", id: "new-note", title: "Новая заметка", icon: <I.IPlus />, key: "⌘N", run: () => void ws.newNote() },
      { kind: "cmd", id: "new-board", title: "Новая доска", icon: <I.IBoard />, run: onNewBoard },
      { kind: "cmd", id: "new-base", title: "Новая таблица-база", icon: <I.IBase />, run: () => ws.newBase() },
      { kind: "cmd", id: "today", title: "Заметка на сегодня", icon: <I.ICalendar />, run: () => void ws.openDaily() },
      { kind: "cmd", id: "graph", title: "Граф связей", icon: <I.IGraph />, run: () => ws.openPage("graph") },
      { kind: "cmd", id: "tags", title: "Все теги", icon: <I.ITag />, run: () => ws.openPage("tags") },
      { kind: "cmd", id: "trash", title: "Корзина", icon: <I.ITrash />, run: () => ws.openPage("trash") },
      { kind: "cmd", id: "export", title: "Скачать всё (ZIP)", icon: <I.IDownload />, run: () => { location.href = "/api/export"; } },
    ];
    if (term.startsWith("#")) {
      return (full?.notes ?? []).map((n) => ({ kind: "note" as const, id: n.id, title: n.title, sub: n.snippet }));
    }
    const items = [
      ...ws.tree.notes.map((n) => ({ kind: "note" as const, id: n.id, title: n.title, t: n.updatedAt })),
      ...ws.tree.boards.map((b) => ({ kind: "board" as const, id: b.id, title: b.title, t: b.updatedAt })),
    ];
    if (!term) {
      return [...items.sort((a, b) => b.t.localeCompare(a.t)).slice(0, 8).map(({ t: _t, ...r }) => r), ...cmds];
    }
    const byTitle = items
      .map((it) => ({ it, i: fold(it.title).indexOf(term) }))
      .filter((x) => x.i >= 0)
      .sort((a, b) => (a.i === 0 ? 0 : 1) - (b.i === 0 ? 0 : 1) || a.it.title.length - b.it.title.length)
      .slice(0, 20)
      .map((x) => ({ kind: x.it.kind, id: x.it.id, title: x.it.title }));
    const seen = new Set(byTitle.map((r) => r.kind + r.id));
    const byText: Row[] = [
      ...(full?.notes ?? []).filter((n) => !seen.has("note" + n.id)).map((n) => ({ kind: "note" as const, id: n.id, title: n.title, sub: n.snippet })),
      ...(full?.boards ?? []).filter((b) => !seen.has("board" + b.id)).map((b) => ({ kind: "board" as const, id: b.id, title: b.title, sub: "найдено на доске" })),
    ];
    const exact = items.some((it) => fold(it.title) === term);
    return [
      ...byTitle, ...byText,
      ...(!exact ? [{ kind: "create" as const, id: "create", title: q.trim() }] : []),
      ...cmds.filter((c) => fold(c.title).includes(term)),
    ];
  }, [q, full, ws, onNewBoard]);

  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [sel]);

  function run(r: Row) {
    onClose();
    if (r.kind === "note") ws.openNote(r.id);
    else if (r.kind === "board") ws.openBoard(r.id);
    else if (r.kind === "create") void ws.newNote({ title: r.title });
    else if (r.kind === "cmd") r.run();
  }

  const firstCmd = rows.findIndex((r) => r.kind === "cmd");

  return (
    <div className="overlay" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Поиск и команды" onClick={(e) => e.stopPropagation()}>
        <input autoFocus value={q} placeholder="Название, текст или #тег…" aria-label="Что найти" role="combobox" aria-expanded aria-controls="pal-list"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, rows.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            else if (e.key === "Enter" && rows[sel]) { e.preventDefault(); run(rows[sel]); }
          }} />
        <ul id="pal-list" role="listbox" ref={listRef}>
          {rows.map((r, i) => (
            <li key={r.kind + r.id}>
              {i === firstCmd && <div className="sec">Команды</div>}
              <button role="option" aria-selected={i === sel} onMouseMove={() => sel !== i && setSel(i)} onClick={() => run(r)}>
                {r.kind === "note" ? <I.INote /> : r.kind === "board" ? <I.IBoard /> : r.kind === "create" ? <I.IPlus /> : r.kind === "cmd" ? r.icon : null}
                <span className="t">
                  {r.kind === "create" ? <>Создать заметку «{r.title}»</> : r.title}
                  {"sub" in r && r.sub && <small>{r.sub}</small>}
                </span>
                {r.kind === "cmd" && r.key && <kbd>{r.key}</kbd>}
              </button>
            </li>
          ))}
          {!rows.length && <li className="none">{loading ? "Ищу…" : q.trim().startsWith("#") ? "Нет заметок с этим тегом" : "Ничего не нашлось"}</li>}
        </ul>
      </div>
    </div>
  );
}
