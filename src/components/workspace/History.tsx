"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { useWs } from "./Workspace";
import { renderNote } from "@/lib/render";
import { cellText, type BaseData } from "@/lib/base";
import type { BoardScene } from "@/db/schema";
import * as I from "./icons";

type VItem = { id: string; title: string; reason: "edit" | "restore"; createdAt: string };
type VFull = VItem & { data: { content?: string; scene?: BoardScene } };

const fmtDay = (d: Date) => {
  const today = new Date(); const y = new Date(today); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Сегодня";
  if (d.toDateString() === y.toDateString()) return "Вчера";
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};
const fmtTime = (d: Date) => d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

/**
 * История версий заметки, доски или базы: список снимков слева, просмотр справа, «Вернуть эту версию».
 * Перед возвратом текущее состояние само попадает в историю — возврат тоже можно отменить.
 */
export function HistoryDialog({ kind, id, title, flush, onClose }: {
  kind: "note" | "board"; id: string; title: string; flush: () => Promise<void> | void; onClose: () => void;
}) {
  const ws = useWs();
  const [list, setList] = useState<VItem[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [full, setFull] = useState<Record<string, VFull>>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Сначала сохранить несохранённое — тогда в списке есть всё, что было до этой минуты.
    void Promise.resolve(flush()).catch(() => {}).then(() => api<{ versions: VItem[] }>(`/api/versions?kind=${kind}&id=${id}`))
      .then((r) => { setList(r.versions); setSel(r.versions[0]?.id ?? null); })
      .catch((e) => setErr((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id]);
  useEffect(() => {
    if (!sel || full[sel]) return;
    api<{ version: VFull }>(`/api/versions/${sel}`).then((r) => setFull((f) => ({ ...f, [sel]: r.version }))).catch((e) => setErr((e as Error).message));
  }, [sel, full]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose, busy]);

  async function restore() {
    if (!sel) return;
    setBusy(true);
    try {
      await flush();
      await api(`/api/versions/${sel}`, { method: "POST" });
      const v = list?.find((x) => x.id === sel);
      onClose();
      ws.reloadDoc(kind);
      ws.toast(`Вернул версию от ${v ? fmtDay(new Date(v.createdAt)).toLowerCase() + ", " + fmtTime(new Date(v.createdAt)) : "выбранного времени"}. Прежний вид тоже сохранён в истории`);
    } catch (e) { ws.toast((e as Error).message); setBusy(false); }
  }

  const groups = useMemo(() => {
    const g: { day: string; items: VItem[] }[] = [];
    for (const v of list ?? []) {
      const day = fmtDay(new Date(v.createdAt));
      if (g.at(-1)?.day !== day) g.push({ day, items: [] });
      g.at(-1)!.items.push(v);
    }
    return g;
  }, [list]);
  const cur = sel ? full[sel] : undefined;
  const what = kind === "note" ? "заметки" : "документа";

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog hist-dialog" role="dialog" aria-modal="true" aria-labelledby="hist-h" onClick={(e) => e.stopPropagation()}>
        <div className="hist-head">
          <h2 id="hist-h">История: «{title}»</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть историю"><I.IClose /></button>
        </div>
        {err ? <p className="hist-empty">{err}</p> : list === null ? <p className="hist-empty">Загружаю…</p> : list.length === 0 ? (
          <p className="hist-empty">Версий пока нет. Они появляются сами, пока вы работаете: не чаще раза в 10 минут сохраняется вид {what} до правки.</p>
        ) : (
          <div className="hist-body">
            <nav className="hist-list" aria-label="Версии">
              {groups.map((g) => (
                <div key={g.day}>
                  <div className="hist-day">{g.day}</div>
                  {g.items.map((v) => (
                    <button key={v.id} className={"hist-item" + (v.id === sel ? " on" : "")} aria-current={v.id === sel} onClick={() => setSel(v.id)}>
                      <span className="hist-time">{fmtTime(new Date(v.createdAt))}</span>
                      <span className="hist-sub">{v.reason === "restore" ? "до возврата версии" : v.title !== title ? `«${v.title}»` : "до правки"}</span>
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <div className="hist-view">
              <div className="hist-preview">{cur ? <Preview kind={kind} v={cur} /> : <p className="hist-empty">Загружаю…</p>}</div>
              <div className="hist-actions">
                <span className="hist-note">Текущий вид не пропадёт: он тоже сохранится в истории.</span>
                <button className="btn primary" disabled={!cur || busy} onClick={() => void restore()}><I.IHistory width={16} />{busy ? "Возвращаю…" : "Вернуть эту версию"}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Preview({ kind, v }: { kind: "note" | "board"; v: VFull }) {
  if (kind === "note") {
    const html = renderNote(v.data.content ?? "", () => true);
    return <article className="reading hist-md" dangerouslySetInnerHTML={{ __html: html }} />;
  }
  const s = v.data.scene;
  if (s?.kind === "base" && s.base) return <BaseTable base={s.base} />;
  return <BoardShot scene={s} />;
}

export function BaseTable({ base, noteTitle }: { base: BaseData; noteTitle?: (id: string) => string }) {
  const rows = base.rows.slice(0, 200);
  return (
    <div className="hist-table-wrap">
      <table className="hist-table">
        <thead><tr>{base.fields.map((f) => <th key={f.id} scope="col">{f.name}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}>{base.fields.map((f) => <td key={f.id}>{cellText(f, r.cells[f.id], noteTitle ?? (() => "заметка"))}</td>)}</tr>)}
        </tbody>
      </table>
      {base.rows.length > rows.length && <p className="hist-more">И ещё {base.rows.length - rows.length}</p>}
      {base.rows.length === 0 && <p className="hist-more">Записей нет</p>}
    </div>
  );
}

function BoardShot({ scene }: { scene?: BoardScene }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"load" | "ok" | "empty" | "err">("load");
  useEffect(() => {
    let alive = true;
    // Карточки заметок в картинке — белые прямоугольники (иначе Excalidraw пишет в них служебный адрес).
    const els = ((scene?.elements ?? []) as { isDeleted?: boolean; type?: string }[]).filter((e) => !e.isDeleted)
      .map((e) => (e.type === "embeddable" ? { ...e, type: "rectangle", backgroundColor: "#ffffff", fillStyle: "solid", strokeColor: "#DDE1E8", link: null } : e));
    if (!els.length) { setState("empty"); return; }
    import("@excalidraw/excalidraw").then(async ({ exportToSvg }) => {
      const svg = await exportToSvg({ elements: els as never, appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false } as never, files: null, exportPadding: 24 });
      if (!alive || !ref.current) return;
      svg.removeAttribute("width"); svg.removeAttribute("height");
      svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Вид доски в этой версии");
      ref.current.replaceChildren(svg);
      setState("ok");
    }).catch(() => alive && setState("err"));
    return () => { alive = false; };
  }, [scene]);
  return (
    <div className="hist-board">
      {state === "load" && <p className="hist-empty">Рисую доску…</p>}
      {state === "empty" && <p className="hist-empty">Доска в этой версии пустая</p>}
      {state === "err" && <p className="hist-empty">Не получилось показать доску, но вернуть версию можно</p>}
      <div ref={ref} className="hist-svg" hidden={state !== "ok"} />
    </div>
  );
}
