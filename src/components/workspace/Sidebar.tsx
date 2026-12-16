"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type FolderT, type ItemT } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";

type Kind = "note" | "board" | "folder";
type Entry = { kind: Kind; id: string; title: string };
const DND = "application/x-mo-item";
export const DND_NOTE = "application/x-mo-note";

const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

export function Sidebar({ loaded, onClose, onImport, onMenu, userName }: { loaded: boolean; onClose: () => void; onImport: () => void; onMenu: () => void; userName: string }) {
  const ws = useWs();
  const { tree, view } = ws;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; e: Entry; parentId: string | null } | null>(null);
  const [moving, setMoving] = useState<Entry | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  useEffect(() => { try { setOpen(JSON.parse(localStorage.getItem("mo-open") ?? "{}")); } catch {} }, []);
  const toggle = (id: string, v?: boolean) => setOpen((o) => {
    const n = { ...o, [id]: v ?? !o[id] };
    localStorage.setItem("mo-open", JSON.stringify(n));
    return n;
  });

  const byParent = useMemo(() => {
    const m = new Map<string | null, { folders: FolderT[]; items: (ItemT & { kind: "note" | "board" })[] }>();
    const get = (k: string | null) => { let v = m.get(k); if (!v) { v = { folders: [], items: [] }; m.set(k, v); } return v; };
    const folderIds = new Set(tree.folders.map((f) => f.id));
    for (const f of tree.folders) get(f.parentId && folderIds.has(f.parentId) ? f.parentId : null).folders.push(f);
    for (const n of tree.notes) get(n.folderId && folderIds.has(n.folderId) ? n.folderId : null).items.push({ ...n, kind: "note" });
    for (const b of tree.boards) get(b.folderId && folderIds.has(b.folderId) ? b.folderId : null).items.push({ ...b, kind: "board" });
    for (const v of m.values()) {
      v.folders.sort((a, b) => collator.compare(a.name, b.name));
      v.items.sort((a, b) => collator.compare(a.title, b.title));
    }
    return m;
  }, [tree]);

  const pinned = useMemo(() => [
    ...tree.notes.filter((n) => n.pinned).map((n) => ({ ...n, kind: "note" as const })),
    ...tree.boards.filter((b) => b.pinned).map((b) => ({ ...b, kind: "board" as const })),
  ].sort((a, b) => collator.compare(a.title, b.title)), [tree]);

  // Раскрыть папку открытой заметки.
  useEffect(() => {
    const it = tree.notes.find((n) => n.id === view.note) ?? tree.boards.find((b) => b.id === view.board);
    let fid = it?.folderId ?? null;
    const add: Record<string, boolean> = {};
    for (let i = 0; fid && i < 30; i++) { if (!open[fid]) add[fid] = true; fid = tree.folders.find((f) => f.id === fid)?.parentId ?? null; }
    if (Object.keys(add).length) setOpen((o) => ({ ...o, ...add }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.note, view.board, tree.folders.length]);

  async function move(e: Entry, folderId: string | null) {
    try {
      if (e.kind === "folder") {
        if (e.id === folderId) return;
        await api(`/api/folders/${e.id}`, { method: "PATCH", body: { parentId: folderId } });
      } else await api(`/api/${e.kind}s/${e.id}`, { method: "PATCH", body: { folderId } });
      if (folderId) toggle(folderId, true);
      await ws.refresh();
    } catch (err) { ws.toast((err as Error).message); }
  }

  async function rename(e: Entry, title: string) {
    setRenaming(null);
    const t = title.trim();
    if (!t || t === e.title) return;
    try {
      if (e.kind === "folder") await api(`/api/folders/${e.id}`, { method: "PATCH", body: { name: t } });
      else {
        const r = await api<{ renamedIn?: number }>(`/api/${e.kind}s/${e.id}`, { method: "PATCH", body: { title: t } });
        if (r.renamedIn) ws.toast(`Ссылки обновлены в заметках: ${r.renamedIn}`);
      }
      await ws.refresh();
      if (e.kind === "note" && view.note === e.id) window.dispatchEvent(new CustomEvent("mo:note-renamed", { detail: { id: e.id } }));
    } catch (err) { ws.toast((err as Error).message); }
  }

  async function removeFolder(e: Entry) {
    const count = countInside(e.id);
    if (count > 0 && !confirm(`Удалить папку «${e.title}»? Заметки и доски внутри (${count}) уйдут в корзину.`)) return;
    try { await api(`/api/folders/${e.id}`, { method: "DELETE" }); await ws.refresh(); }
    catch (err) { ws.toast((err as Error).message); }
  }
  function countInside(fid: string): number {
    const b = byParent.get(fid);
    if (!b) return 0;
    return b.items.length + b.folders.reduce((s, f) => s + countInside(f.id), 0);
  }

  async function togglePin(e: Entry, pinnedNow: boolean) {
    try { await api(`/api/${e.kind}s/${e.id}`, { method: "PATCH", body: { pinned: !pinnedNow } }); await ws.refresh(); }
    catch (err) { ws.toast((err as Error).message); }
  }

  const dragProps = (e: Entry) => ({
    draggable: renaming !== e.id,
    onDragStart: (ev: React.DragEvent) => {
      ev.dataTransfer.setData(DND, JSON.stringify(e));
      if (e.kind === "note") ev.dataTransfer.setData(DND_NOTE, e.id);
      ev.dataTransfer.effectAllowed = "copyMove";
    },
  });
  const dropProps = (folderId: string | null) => ({
    onDragOver: (ev: React.DragEvent) => { if (ev.dataTransfer.types.includes(DND)) { ev.preventDefault(); ev.stopPropagation(); setDropTarget(folderId ?? "root"); } },
    onDragLeave: () => setDropTarget((t) => (t === (folderId ?? "root") ? null : t)),
    onDrop: (ev: React.DragEvent) => {
      const raw = ev.dataTransfer.getData(DND);
      setDropTarget(null);
      if (!raw) return;
      ev.preventDefault(); ev.stopPropagation();
      void move(JSON.parse(raw) as Entry, folderId);
    },
  });

  function openMenu(ev: React.MouseEvent, e: Entry, parentId: string | null) {
    ev.preventDefault(); ev.stopPropagation();
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const x = ev.type === "contextmenu" ? ev.clientX : r.right - 4;
    const y = ev.type === "contextmenu" ? ev.clientY : r.bottom + 2;
    setMenu({ x: Math.min(x, innerWidth - 230), y: Math.min(y, innerHeight - 320), e, parentId });
  }

  function renderItem(it: ItemT & { kind: "note" | "board" }, inPinned = false) {
    const e: Entry = { kind: it.kind, id: it.id, title: it.title };
    const on = it.kind === "note" ? view.note === it.id : view.board === it.id;
    return (
      <div key={(inPinned ? "p" : "") + it.kind + it.id} role="treeitem" aria-selected={on}>
        <div className={"tree-item" + (on ? " on" : "")} {...dragProps(e)} onContextMenu={(ev) => openMenu(ev, e, it.folderId)}
          onClick={() => (it.kind === "note" ? ws.openNote(it.id) : ws.openBoard(it.id))}
          onKeyDown={(ev) => { if (ev.key === "Enter") (it.kind === "note" ? ws.openNote(it.id) : ws.openBoard(it.id)); if (ev.key === "F2") setRenaming(it.id); }}
          tabIndex={0}>
          {it.kind === "note" ? <I.INote /> : it.isBase ? <I.IBase /> : <I.IBoard />}
          {renaming === it.id && !inPinned
            ? <RenameInput value={it.title} onDone={(t) => rename(e, t)} />
            : <span className="name" title={it.title}>{it.title}</span>}
          <button className="icon-btn more" aria-label={`Действия: ${it.title}`} aria-expanded={menu?.e.id === it.id} onClick={(ev) => openMenu(ev, e, it.folderId)}><I.IMore /></button>
        </div>
      </div>
    );
  }

  function renderFolder(f: FolderT): React.ReactNode {
    const e: Entry = { kind: "folder", id: f.id, title: f.name };
    const isOpen = !!open[f.id];
    const kids = byParent.get(f.id);
    return (
      <div key={"f" + f.id} role="treeitem" aria-expanded={isOpen} aria-selected={false}>
        <div className={"tree-item" + (dropTarget === f.id ? " drop" : "")} {...dragProps(e)} {...dropProps(f.id)} tabIndex={0}
          onClick={() => toggle(f.id)} onContextMenu={(ev) => openMenu(ev, e, f.parentId)}
          onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(f.id); } if (ev.key === "ArrowRight") toggle(f.id, true); if (ev.key === "ArrowLeft") toggle(f.id, false); if (ev.key === "F2") setRenaming(f.id); }}>
          {isOpen ? <I.IFolderOpen /> : <I.IFolder />}
          {renaming === f.id ? <RenameInput value={f.name} onDone={(t) => rename(e, t)} /> : <span className="name" title={f.name}>{f.name}</span>}
          <button className="icon-btn more" aria-label={`Действия: ${f.name}`} onClick={(ev) => openMenu(ev, e, f.parentId)}><I.IMore /></button>
        </div>
        {isOpen && (
          <div className="tree-children" role="group">
            {kids?.folders.map(renderFolder)}
            {kids?.items.map((it) => renderItem(it))}
            {!kids?.folders.length && !kids?.items.length && <div style={{ color: "var(--ink-4)", fontSize: 12.5, padding: "4px 8px" }}>Пусто — перетащите сюда</div>}
          </div>
        )}
      </div>
    );
  }

  const root = byParent.get(null);
  const empty = loaded && !tree.notes.length && !tree.boards.length && !tree.folders.length;

  return (
    <aside className="side" aria-label="Заметки и доски">
      <div className="side-head">
        <button className="search-btn" onClick={() => ws.openPalette()}><I.ISearch width={16} />Поиск или команда<kbd>⌘K</kbd></button>
        <div className="side-actions">
          <button className="btn" onClick={() => void ws.newNote()} title="Новая заметка (⌘N)"><I.INote width={15} />Заметка</button>
          <button className="btn" onClick={() => ws.newBoard()} title="Новая доска"><I.IBoard width={15} />Доска</button>
          <button className="btn" onClick={() => ws.newBase()} title="Новая таблица-база"><I.IBase width={15} />База</button>
        </div>
      </div>
      <div className="side-body" {...dropProps(null)} style={dropTarget === "root" ? { background: "var(--cobalt-wash)" } : undefined}>
        {pinned.length > 0 && (
          <>
            <div className="grp">Закреплённые</div>
            <div role="tree" aria-label="Закреплённые">{pinned.map((p) => renderItem(p, true))}</div>
          </>
        )}
        <div className="grp">
          Все файлы
          <button className="icon-btn" title="Новая папка" aria-label="Новая папка" onClick={async () => { const id = await ws.newFolder(null); if (id) setRenaming(id); }}><I.IFolder /></button>
        </div>
        {!loaded && <div style={{ color: "var(--ink-4)", padding: "4px 8px" }}>Загружаю…</div>}
        {empty && (
          <div style={{ color: "var(--ink-3)", padding: "6px 8px", fontSize: 13 }}>
            Здесь появятся заметки и доски. Начните с кнопки «Заметка» или <button className="btn ghost sm" style={{ padding: 0, height: "auto", color: "var(--cobalt)" }} onClick={onImport}>импортируйте хранилище Obsidian</button>.
          </div>
        )}
        <div role="tree" aria-label="Все файлы">
          {root?.folders.map(renderFolder)}
          {root?.items.map((it) => renderItem(it))}
        </div>
      </div>

      {menu && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 59 }} onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <ItemMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={menuItems(menu.e)} />
        </>
      )}
      {moving && <MoveDialog entry={moving} onClose={() => setMoving(null)} onPick={(fid) => { const e = moving; setMoving(null); void move(e, fid); }} />}
      <div className="side-foot">
        <button className="btn ghost" onClick={onMenu}><I.IMore width={16} />{userName}: аккаунт, граф, корзина</button>
      </div>
      <button className="sr-only" onClick={onClose}>Закрыть список</button>
    </aside>
  );

  function menuItems(e: Entry): MenuItem[] {
    const close = () => setMenu(null);
    if (e.kind === "folder") return [
      { label: "Новая заметка здесь", icon: <I.INote />, run: () => { close(); toggle(e.id, true); void ws.newNote({ folderId: e.id }); } },
      { label: "Новая доска здесь", icon: <I.IBoard />, run: () => { close(); toggle(e.id, true); ws.newBoard({ folderId: e.id }); } },
      { label: "Новая база здесь", icon: <I.IBase />, run: () => { close(); toggle(e.id, true); ws.newBase({ folderId: e.id }); } },
      { label: "Новая папка внутри", icon: <I.IFolder />, run: async () => { close(); toggle(e.id, true); const id = await ws.newFolder(e.id); if (id) setRenaming(id); } },
      "-",
      { label: "Переименовать", icon: <I.IPen />, run: () => { close(); setRenaming(e.id); } },
      { label: "Переместить…", icon: <I.IFolderOpen />, run: () => { close(); setMoving(e); } },
      "-",
      { label: "Удалить папку", icon: <I.ITrash />, danger: true, run: () => { close(); void removeFolder(e); } },
    ];
    const item = (e.kind === "note" ? tree.notes : tree.boards).find((x) => x.id === e.id);
    const isPinned = !!item?.pinned;
    return [
      ...(e.kind === "note" && view.board ? [{ label: "Положить на открытую доску", icon: <I.ISticky />, run: () => { close(); ws.addNoteToBoard(e.id); } }] : []),
      { label: "Переименовать", icon: <I.IPen />, run: () => { close(); setRenaming(e.id); } },
      { label: isPinned ? "Открепить" : "Закрепить сверху", icon: <I.IPin />, run: () => { close(); void togglePin(e, isPinned); } },
      { label: "Переместить…", icon: <I.IFolderOpen />, run: () => { close(); setMoving(e); } },
      "-",
      { label: "В корзину", icon: <I.ITrash />, danger: true, run: () => { close(); void ws.remove(e.kind as "note" | "board", e.id, e.title); } },
    ];
  }
}

type MenuItem = "-" | { label: string; icon: React.ReactNode; run: () => void; danger?: boolean };

export function ItemMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const bs = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
        const i = bs.indexOf(document.activeElement as HTMLButtonElement);
        bs[(i + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length]?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="menu" ref={ref} style={{ left: x, top: y }} role="menu">
      {items.map((it, i) => it === "-" ? <hr key={i} /> : (
        <button key={i} role="menuitem" className={it.danger ? "danger" : ""} onClick={it.run}>
          <span style={{ width: 16, height: 16, display: "inline-grid" }}>{it.icon}</span>{it.label}
        </button>
      ))}
    </div>
  );
}

function RenameInput({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const finish = (v: string) => { if (done.current) return; done.current = true; onDone(v); };
  return (
    <input ref={ref} className="tree-rename" defaultValue={value} maxLength={200} aria-label="Новое название"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") finish(e.currentTarget.value); if (e.key === "Escape") finish(value); }}
      onBlur={(e) => finish(e.currentTarget.value)} />
  );
}

function MoveDialog({ entry, onClose, onPick }: { entry: Entry; onClose: () => void; onPick: (folderId: string | null) => void }) {
  const { tree } = useWs();
  const rows: { id: string | null; name: string; depth: number }[] = [{ id: null, name: "Корень (без папки)", depth: 0 }];
  const walk = (parent: string | null, depth: number) => {
    for (const f of tree.folders.filter((x) => x.parentId === parent).sort((a, b) => collator.compare(a.name, b.name))) {
      if (entry.kind === "folder" && f.id === entry.id) continue; // нельзя в саму себя
      rows.push({ id: f.id, name: f.name, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 1);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="mv-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="mv-h">Переместить «{entry.title}»</h2>
        <p>Выберите папку.</p>
        <div className="rows" style={{ maxHeight: "50vh", overflow: "auto" }}>
          {rows.map((r) => (
            <button key={r.id ?? "root"} className="row" style={{ border: 0, background: "none", textAlign: "left", paddingLeft: 10 + r.depth * 16 }} onClick={() => onPick(r.id)}>
              <I.IFolder width={16} color="var(--ink-3)" /><span className="grow">{r.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
