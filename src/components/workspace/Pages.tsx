"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";

type Trash = { notes: { id: string; title: string; deletedAt: string }[]; boards: { id: string; title: string; deletedAt: string }[] };
const fmt = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export function TrashPage() {
  const ws = useWs();
  const [data, setData] = useState<Trash | null>(null);
  const load = useCallback(() => api<Trash>("/api/trash").then(setData).catch((e) => ws.toast((e as Error).message)), [ws]);
  useEffect(() => { void load(); }, [load]);

  async function act(body: object, done: string) {
    try { await api("/api/trash", { body }); await load(); await ws.refresh(); ws.toast(done); }
    catch (e) { ws.toast((e as Error).message); }
  }
  const rows = data ? [...data.notes.map((n) => ({ ...n, kind: "note" as const })), ...data.boards.map((b) => ({ ...b, kind: "board" as const }))].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)) : [];

  return (
    <div className="page">
      <div className="page-inner">
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <h1 style={{ flex: 1 }}>Корзина</h1>
          {rows.length > 0 && <button className="btn danger sm" onClick={() => { if (confirm(`Удалить навсегда всё в корзине (${rows.length})? Вернуть будет нельзя.`)) void act({ action: "empty" }, "Корзина очищена"); }}>Очистить корзину</button>}
        </div>
        <p className="lead">Удалённое лежит здесь, пока вы не очистите корзину.</p>
        {!data ? <div className="empty-state">Загружаю…</div> : !rows.length ? (
          <div className="empty-state"><h2>Корзина пуста</h2><p>Удалённые заметки и доски появятся здесь.</p></div>
        ) : (
          <div className="rows">
            {rows.map((r) => (
              <div className="row" key={r.kind + r.id}>
                {r.kind === "note" ? <I.INote width={18} color="var(--ink-3)" /> : <I.IBoard width={18} color="var(--ink-3)" />}
                <div className="grow"><div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.title}</div><small>удалено {fmt.format(new Date(r.deletedAt))}</small></div>
                <button className="btn sm" onClick={() => void act({ action: "restore", kind: r.kind, id: r.id }, `«${r.title}» восстановлено`)}>Восстановить</button>
                <button className="btn sm danger" onClick={() => { if (confirm(`Удалить «${r.title}» навсегда? Вернуть будет нельзя.`)) void act({ action: "purge", kind: r.kind, id: r.id }, "Удалено навсегда"); }}>Удалить</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function TagsPage() {
  const ws = useWs();
  const [tags, setTags] = useState<{ tag: string; count: number }[] | null>(null);
  useEffect(() => { api<{ tags: { tag: string; count: number }[] }>("/api/tags").then((r) => setTags(r.tags)).catch((e) => ws.toast((e as Error).message)); }, [ws]);
  return (
    <div className="page">
      <div className="page-inner">
        <h1>Теги</h1>
        <p className="lead">Щёлкните тег, чтобы увидеть все заметки с ним. Ставятся в тексте через решётку: #идея.</p>
        {!tags ? <div className="empty-state">Загружаю…</div> : !tags.length ? (
          <div className="empty-state"><h2>Тегов пока нет</h2><p>Напишите в любой заметке #проект или #идея — тег появится здесь.</p></div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {tags.map((t) => (
              <button key={t.tag} className="chip" style={{ height: 30, fontSize: 14 }} onClick={() => ws.openPalette("#" + t.tag)}>
                #{t.tag}<span style={{ color: "var(--ink-4)", marginLeft: 6 }}>{t.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
