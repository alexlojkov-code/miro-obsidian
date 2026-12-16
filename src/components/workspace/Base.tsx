"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";
import { HistoryDialog } from "./History";
import { ShareDialog } from "./Share";
import {
  BASE_TEMPLATES, FIELD_TYPES, LIMITS, OPTION_COLORS, baseToCsv, cellText, rid,
  type BaseData, type BaseTemplate, type CellValue, type Field, type FieldType, type Option, type Row, type ViewType,
} from "@/lib/base";

type Icon = React.FC<React.SVGProps<SVGSVGElement>>;
const TYPE_ICON: Record<FieldType, Icon> = {
  text: I.IFText, number: I.IFNumber, select: I.IFSelect, multi: I.IFMulti, date: I.IFDate, check: I.IFCheck, url: I.IFUrl, note: I.INote,
};
const VIEWS: { type: ViewType; name: string; Icon: Icon }[] = [
  { type: "table", name: "Таблица", Icon: I.IBase },
  { type: "cards", name: "Карточки", Icon: I.ICards },
  { type: "kanban", name: "Канбан", Icon: I.IKanban },
];

type Pop =
  | { kind: "options" | "note"; rowId: string; fieldId: string; r: DOMRect }
  | { kind: "field"; fieldId: string; r: DOMRect }
  | { kind: "newField"; r: DOMRect };

const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const isEmpty = (v: CellValue | undefined) => v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && !v.length);
/** Только http(s): никаких javascript: и прочих схем в ссылках. */
function safeUrl(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s)) return "https://" + s;
  return null;
}
const fmtDate = (s: string) => {
  const d = new Date(s + "T00:00:00");
  return isNaN(+d) ? s : d.toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
};
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
};

export function Base({ id }: { id: string }) {
  const ws = useWs();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const [data, setData] = useState<BaseData | null>(null);
  const dataRef = useRef<BaseData | null>(null);
  const [title, setTitle] = useState("");
  const savedTitle = useRef("");
  const [err, setErr] = useState("");
  const [status, setStatus] = useState<"" | "dirty" | "saving" | "saved" | "error">("");
  const [modal, setModal] = useState<"history" | "share" | null>(null);
  const [msg, setMsg] = useState<{ text: string; actions?: { label: string; run: () => void }[] } | null>(null);
  const [q, setQ] = useState("");
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const version = useRef(0);
  const timer = useRef(0);
  const saving = useRef(false);
  const dirty = useRef(false);

  useEffect(() => {
    let alive = true;
    api<{ board: { title: string; version: number; scene: { kind?: string; base?: BaseData } } }>(`/api/boards/${id}`).then((d) => {
      if (!alive) return;
      if (d.board.scene.kind !== "base" || !d.board.scene.base) { setErr("Это не таблица-база"); return; }
      version.current = d.board.version;
      dataRef.current = d.board.scene.base;
      setData(d.board.scene.base);
      setTitle(d.board.title);
      savedTitle.current = d.board.title;
    }).catch((e) => setErr((e as Error).message));
    return () => { alive = false; };
  }, [id]);

  const save = useCallback(async (opts: { force?: boolean; keepalive?: boolean } = {}) => {
    clearTimeout(timer.current);
    timer.current = 0;
    const b = dataRef.current;
    if (!b || !dirty.current) return;
    if (saving.current) { timer.current = window.setTimeout(() => void save(), 400); return; }
    saving.current = true;
    dirty.current = false;
    setStatus("saving");
    try {
      const r = await api<{ version: number }>(`/api/boards/${id}`, {
        method: "PATCH", keepalive: opts.keepalive,
        body: { scene: { kind: "base", elements: [], base: b }, version: version.current, force: opts.force },
      });
      version.current = r.version;
      wsRef.current.patchItem("board", id, { updatedAt: new Date().toISOString() });
      setStatus(dirty.current ? "dirty" : "saved");
      setMsg(null);
    } catch (e) {
      const er = e as ApiError;
      dirty.current = true;
      setStatus("error");
      if (er.status === 409) {
        setMsg({
          text: "Базу изменили на другом устройстве.",
          actions: [
            { label: "Загрузить ту версию", run: () => location.reload() },
            { label: "Оставить мою", run: () => { setMsg(null); void save({ force: true }); } },
          ],
        });
      } else {
        setMsg({ text: er.message || "Не сохранилось — повторю через 5 секунд" });
        if (er.status !== 413 && er.status !== 400) timer.current = window.setTimeout(() => void save(), 5000);
      }
    } finally { saving.current = false; }
  }, [id]);

  const update = useCallback((fn: (b: BaseData) => BaseData) => {
    const cur = dataRef.current;
    if (!cur) return;
    const next = fn(cur);
    if (next === cur) return;
    dataRef.current = next;
    setData(next);
    dirty.current = true;
    setStatus("dirty");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = 0; void save(); }, 700);
  }, [save]);

  useEffect(() => {
    const before = () => void save({ keepalive: true });
    addEventListener("pagehide", before);
    // При переходе к другому документу страница жива — сохраняем обычным запросом (keepalive ограничен 64 КБ).
    return () => { removeEventListener("pagehide", before); void save(); };
  }, [save]);

  // Esc: сначала всплывающее окно, потом карточка записи.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pop) { setPop(null); e.stopPropagation(); return; }
      if (openRow && !(e.target as HTMLElement).closest("input, textarea")) setOpenRow(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [pop, openRow]);

  const noteTitle = useCallback((nid: string) => ws.tree.notes.find((n) => n.id === nid)?.title, [ws.tree.notes]);

  // ─── Правки ───
  const setCell = (rowId: string, fieldId: string, v: CellValue) =>
    update((b) => ({ ...b, rows: b.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [fieldId]: v } } : r)) }));

  function addRow(cells: Row["cells"] = {}): string | null {
    if ((dataRef.current?.rows.length ?? 0) >= LIMITS.rows) { ws.toast(`В базе может быть до ${LIMITS.rows} записей`); return null; }
    const r: Row = { id: rid(), cells, createdAt: Date.now() };
    update((b) => ({ ...b, rows: [...b.rows, r] }));
    return r.id;
  }
  function deleteRow(rowId: string) {
    const b = dataRef.current;
    const i = b?.rows.findIndex((r) => r.id === rowId) ?? -1;
    if (!b || i < 0) return;
    const row = b.rows[i];
    update((x) => ({ ...x, rows: x.rows.filter((r) => r.id !== rowId) }));
    if (openRow === rowId) setOpenRow(null);
    ws.toast("Запись удалена", { label: "Вернуть", run: () => update((x) => ({ ...x, rows: [...x.rows.slice(0, i), row, ...x.rows.slice(i)] })) });
  }

  const patchField = (fid: string, p: Partial<Field>) => update((b) => ({ ...b, fields: b.fields.map((f) => (f.id === fid ? { ...f, ...p } : f)) }));

  function addField(type: FieldType): string | null {
    const b = dataRef.current;
    if (!b) return null;
    if (b.fields.length >= LIMITS.fields) { ws.toast(`Полей может быть до ${LIMITS.fields}`); return null; }
    const base = FIELD_TYPES.find((t) => t.type === type)!.name;
    let name = base;
    for (let i = 2; b.fields.some((f) => f.name === name); i++) name = `${base} ${i}`;
    const f: Field = { id: rid(), name, type, ...(type === "select" || type === "multi" ? { options: [] } : {}) };
    update((x) => ({ ...x, fields: [...x.fields, f] }));
    return f.id;
  }
  function deleteField(fid: string) {
    const b = dataRef.current;
    if (!b || fid === b.fields[0].id) return;
    const i = b.fields.findIndex((f) => f.id === fid);
    const field = b.fields[i];
    const values = new Map(b.rows.map((r) => [r.id, r.cells[fid]]));
    setPop(null);
    update((x) => ({ ...x, fields: x.fields.filter((f) => f.id !== fid), rows: x.rows.map((r) => { const { [fid]: _, ...rest } = r.cells; return { ...r, cells: rest }; }) }));
    ws.toast(`Поле «${field.name}» удалено`, {
      label: "Вернуть",
      run: () => update((x) => ({
        ...x, fields: [...x.fields.slice(0, i), field, ...x.fields.slice(i)],
        rows: x.rows.map((r) => (values.get(r.id) === undefined ? r : { ...r, cells: { ...r.cells, [fid]: values.get(r.id)! } })),
      })),
    });
  }
  function moveField(fid: string, d: -1 | 1) {
    update((b) => {
      const i = b.fields.findIndex((f) => f.id === fid), j = i + d;
      if (i < 1 || j < 1 || j >= b.fields.length) return b;
      const fs = [...b.fields];
      [fs[i], fs[j]] = [fs[j], fs[i]];
      return { ...b, fields: fs };
    });
  }
  /** Смена типа поля: значения переводим, а не теряем, где это возможно. */
  function changeType(fid: string, type: FieldType) {
    update((b) => {
      const old = b.fields.find((f) => f.id === fid);
      if (!old || old.type === type || fid === b.fields[0].id) return b;
      let options: Option[] = old.options ? [...old.options] : [];
      const optFor = (name: string) => {
        const n = name.trim();
        if (!n) return null;
        let o = options.find((x) => fold(x.name) === fold(n));
        if (!o && options.length < LIMITS.options) { o = { id: rid(), name: n.slice(0, 120), color: OPTION_COLORS[(options.length + 1) % OPTION_COLORS.length] }; options = [...options, o]; }
        return o?.id ?? null;
      };
      const conv = (v: CellValue | undefined): CellValue => {
        if (isEmpty(v)) return null;
        const text = cellText(old, v ?? null, noteTitle);
        switch (type) {
          case "text": case "url": return text.slice(0, LIMITS.text);
          case "number": { const n = parseFloat(text.replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? n : null; }
          case "check": return Boolean(v);
          case "date": return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
          case "select": return old.type === "multi" && Array.isArray(v) ? v[0] ?? null : old.type === "select" ? v ?? null : optFor(text.split(",")[0]);
          case "multi": return old.type === "select" ? [v as string] : old.type === "multi" ? v ?? null : text.split(",").map(optFor).filter(Boolean) as string[];
          case "note": return wsRef.current.tree.notes.find((n) => fold(n.title) === fold(text))?.id ?? null;
        }
      };
      const rows = b.rows.map((r) => ({ ...r, cells: { ...r.cells, [fid]: conv(r.cells[fid]) } }));
      const keepOpts = type === "select" || type === "multi";
      const fields = b.fields.map((f) => (f.id === fid ? { id: f.id, name: f.name, type, ...(keepOpts ? { options } : {}) } : f));
      return { ...b, fields, rows };
    });
  }
  function createOption(fieldId: string, name: string, rowId?: string) {
    const o: Option = { id: rid(), name: name.trim().slice(0, 120), color: OPTION_COLORS[0] };
    update((b) => {
      const f = b.fields.find((x) => x.id === fieldId);
      if (!f || (f.options?.length ?? 0) >= LIMITS.options) return b;
      o.color = OPTION_COLORS[((f.options?.length ?? 0) + 1) % OPTION_COLORS.length];
      const fields = b.fields.map((x) => (x.id === fieldId ? { ...x, options: [...(x.options ?? []), o] } : x));
      const rows = !rowId ? b.rows : b.rows.map((r) => {
        if (r.id !== rowId) return r;
        const cur = r.cells[fieldId];
        const v: CellValue = f.type === "multi" ? [...(Array.isArray(cur) ? cur : []), o.id] : o.id;
        return { ...r, cells: { ...r.cells, [fieldId]: v } };
      });
      return { ...b, fields, rows };
    });
    return o.id;
  }
  const setViewType = (v: ViewType) => update((b) => ({ ...b, view: v }));
  const setViewOpt = (v: ViewType, p: Partial<NonNullable<BaseData["views"]["table"]>>) =>
    update((b) => ({ ...b, views: { ...b.views, [v]: { type: v, ...b.views[v], ...p } } }));

  async function rename(t: string) {
    const v = t.trim();
    if (!v || v === savedTitle.current) { setTitle(savedTitle.current); return; }
    try { await api(`/api/boards/${id}`, { method: "PATCH", body: { title: v } }); ws.patchItem("board", id, { title: v }); savedTitle.current = v; }
    catch (e) { ws.toast((e as Error).message); setTitle(savedTitle.current); }
  }
  function downloadCsv() {
    if (!data) return;
    const blob = new Blob([baseToCsv(data, noteTitle)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (title.replace(/[\\/:*?"<>|]/g, " ").trim() || "База") + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ─── Что показывать ───
  const view = data?.view ?? "table";
  const vs = data?.views[view];
  const rows = useMemo(() => {
    if (!data) return [];
    let rs = data.rows;
    const term = fold(q.trim());
    if (term) rs = rs.filter((r) => data.fields.some((f) => fold(cellText(f, r.cells[f.id] ?? null, noteTitle)).includes(term)));
    const s = vs?.sort;
    const f = s && data.fields.find((x) => x.id === s.field);
    if (s && f) {
      const key = (r: Row): string | number | null => {
        const v = r.cells[f.id];
        if (isEmpty(v)) return null;
        if (f.type === "number") return Number(v);
        if (f.type === "check") return v ? 1 : 0;
        if (f.type === "select") return f.options?.findIndex((o) => o.id === v) ?? null;
        return cellText(f, v ?? null, noteTitle);
      };
      const dir = s.dir === "asc" ? 1 : -1;
      rs = [...rs].sort((a, b) => {
        const x = key(a), y = key(b);
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // пустые — в конце
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ru", { numeric: true })) * dir;
      });
    }
    return rs;
  }, [data, q, vs?.sort, noteTitle]);

  if (err) return <div className="empty-state"><h2>База не открылась</h2><p>{err}</p><button className="btn" onClick={() => location.reload()}>Повторить</button></div>;

  const statusLabel = status === "saving" ? "Сохраняю…" : status === "dirty" ? "Есть изменения" : status === "saved" ? "Сохранено" : status === "error" ? "Не сохранено" : "";
  type PopIn = { kind: "options" | "note"; rowId: string; fieldId: string } | { kind: "field"; fieldId: string } | { kind: "newField" };
  const openPop = (p: PopIn, el: Element) => setPop({ ...p, r: el.getBoundingClientRect() } as Pop);
  const cellProps = (r: Row, f: Field) => ({
    f, v: r.cells[f.id] ?? null, noteTitle,
    onChange: (v: CellValue) => setCell(r.id, f.id, v),
    onPick: (el: Element) => openPop({ kind: f.type === "note" ? "note" : "options", rowId: r.id, fieldId: f.id }, el),
    onOpenNote: (nid: string) => ws.openNote(nid),
  });
  const titleField = data?.fields[0];
  const row = openRow ? data?.rows.find((r) => r.id === openRow) : null;

  return (
    <>
      <div className="pane-bar">
        <I.IBase width={17} style={{ color: "var(--ink-3)", flex: "none" }} />
        <input className="tree-rename" style={{ flex: 1, border: 0, background: "transparent", fontWeight: 600, height: 30, fontSize: 14 }} value={title} aria-label="Название базы" maxLength={200}
          onChange={(e) => setTitle(e.target.value)} onBlur={(e) => void rename(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setTitle(savedTitle.current); e.currentTarget.blur(); } }} />
        <span className={"status" + (status === "error" ? " err" : "")} aria-live="polite">{statusLabel}</span>
        <button className="icon-btn" onClick={downloadCsv} title="Скачать CSV для Excel" aria-label="Скачать CSV"><I.IDownload /></button>
        <button className="icon-btn" onClick={() => setModal("history")} title="История версий" aria-label="История версий"><I.IHistory /></button>
        <button className="icon-btn" onClick={() => setModal("share")} title="Поделиться ссылкой для просмотра" aria-label="Поделиться"><I.IShare /></button>
        <button className="icon-btn" onClick={() => void ws.remove("board", id, title)} title="В корзину" aria-label="Базу в корзину"><I.ITrash /></button>
        <button className="icon-btn" onClick={ws.closeBoard} title="Закрыть базу" aria-label="Закрыть базу"><I.IClose /></button>
      </div>
      {modal === "history" && <HistoryDialog kind="board" id={id} title={title} flush={() => { clearTimeout(timer.current); timer.current = 0; return save(); }} onClose={() => setModal(null)} />}
      {modal === "share" && <ShareDialog kind="board" id={id} title={title} what="базу" onClose={() => setModal(null)} />}
      {!data ? <div className="empty-state">Открываю базу…</div> : (
        <div className="bs">
          <div className="bs-bar">
            <div className="bs-views" role="tablist" aria-label="Вид">
              {VIEWS.map((v) => (
                <button key={v.type} role="tab" aria-selected={view === v.type} onClick={() => setViewType(v.type)}><v.Icon width={16} />{v.name}</button>
              ))}
            </div>
            {view === "kanban" && data.fields.filter((f) => f.type === "select").length > 1 && (
              <label className="bs-group">Колонки по
                <select value={groupField(data, vs)?.id ?? ""} onChange={(e) => setViewOpt("kanban", { groupBy: e.target.value })}>
                  {data.fields.filter((f) => f.type === "select").map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
            )}
            {vs?.sort && (
              <button className="bs-pill" onClick={() => setViewOpt(view, { sort: null })} title="Убрать сортировку">
                {data.fields.find((f) => f.id === vs.sort!.field)?.name ?? "Поле"} {vs.sort.dir === "asc" ? "↑" : "↓"}<I.IClose width={13} />
              </button>
            )}
            <div className="bs-spacer" />
            <label className="bs-search"><I.ISearch width={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти в базе" aria-label="Найти в базе" /></label>
            <button className="btn sm primary" onClick={() => { const rid_ = addRow(view === "kanban" ? kanbanDefault(data, vs) : {}); if (rid_ && view !== "table") setOpenRow(rid_); }}><I.IPlus width={15} />Запись</button>
          </div>

          {view === "table" && (
            <div className="bs-scroll">
              <table className="bs-table">
                <thead>
                  <tr>
                    <th className="bs-rn"><span className="sr-only">Открыть</span></th>
                    {data.fields.map((f, i) => {
                      const Ic = TYPE_ICON[f.type];
                      const s = vs?.sort?.field === f.id ? vs.sort.dir : null;
                      return (
                        <th key={f.id} className={i === 0 ? "bs-first" : undefined} aria-sort={s === "asc" ? "ascending" : s === "desc" ? "descending" : undefined}>
                          <button className="bs-th" onClick={(e) => openPop({ kind: "field", fieldId: f.id }, e.currentTarget)}>
                            <Ic width={14} /><span>{f.name}</span>{s && <i>{s === "asc" ? "↑" : "↓"}</i>}
                          </button>
                        </th>
                      );
                    })}
                    <th className="bs-addcol"><button className="icon-btn" onClick={(e) => openPop({ kind: "newField" }, e.currentTarget)} title="Добавить поле" aria-label="Добавить поле"><I.IPlus width={16} /></button></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="bs-rn"><button className="icon-btn" onClick={() => setOpenRow(r.id)} title="Открыть запись" aria-label="Открыть запись"><I.IExpand width={14} /></button></td>
                      {data.fields.map((f, i) => <td key={f.id} className={"t-" + f.type + (i === 0 ? " bs-first" : "")}><Cell {...cellProps(r, f)} first={i === 0} /></td>)}
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <Empty q={q} onAdd={() => addRow()} />}
              <button className="bs-addrow" onClick={() => addRow()}><I.IPlus width={15} />Новая запись</button>
            </div>
          )}

          {view === "cards" && (
            <div className="bs-scroll">
              {!rows.length && <Empty q={q} onAdd={() => { const x = addRow(); if (x) setOpenRow(x); }} />}
              <div className="bs-cards">
                {rows.map((r) => (
                  <button key={r.id} className="bs-card" onClick={() => setOpenRow(r.id)}>
                    <b>{titleField && cellText(titleField, r.cells[titleField.id] ?? null) || "Без названия"}</b>
                    {data.fields.slice(1).filter((f) => !isEmpty(r.cells[f.id])).slice(0, 6).map((f) => (
                      <span key={f.id} className="bs-kv"><span>{f.name}</span><Val f={f} v={r.cells[f.id] ?? null} noteTitle={noteTitle} /></span>
                    ))}
                  </button>
                ))}
                {rows.length > 0 && <button className="bs-card add" onClick={() => { const x = addRow(); if (x) setOpenRow(x); }}><I.IPlus width={16} />Новая запись</button>}
              </div>
            </div>
          )}

          {view === "kanban" && (() => {
            const gf = groupField(data, vs);
            if (!gf) return (
              <div className="empty-state">
                <h2>Канбану нужны колонки</h2>
                <p>Колонки берутся из поля «Выбор одного» — например, «Статус».</p>
                <button className="btn primary" onClick={() => update((b) => ({
                  ...b, fields: [...b.fields, { id: "status", name: b.fields.some((f) => f.name === "Статус") ? "Статус 2" : "Статус", type: "select", options: ["Сделать", "В работе", "Готово"].map((n, i) => ({ id: rid(), name: n, color: OPTION_COLORS[i + 1] })) }],
                  views: { ...b.views, kanban: { type: "kanban", groupBy: "status" } },
                }))}>Добавить поле «Статус»</button>
              </div>
            );
            const cols: { id: string | null; name: string; color: string }[] = [{ id: null, name: "Без значения", color: "transparent" }, ...(gf.options ?? [])];
            return (
              <div className="bs-kanban">
                {cols.map((c) => {
                  const list = rows.filter((r) => (r.cells[gf.id] ?? null) === c.id || (c.id === null && !gf.options?.some((o) => o.id === r.cells[gf.id])));
                  if (c.id === null && !list.length) return null;
                  const key = c.id ?? "none";
                  return (
                    <section key={key} className={"bs-col" + (dragOver === key ? " over" : "")} aria-label={c.name}
                      onDragOver={(e) => { if (e.dataTransfer.types.includes("x-mo-row")) { e.preventDefault(); setDragOver(key); } }}
                      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(null); }}
                      onDrop={(e) => { const rId = e.dataTransfer.getData("x-mo-row"); setDragOver(null); if (rId) setCell(rId, gf.id, c.id); }}>
                      <header>
                        <span className={"bs-chip" + (c.id ? "" : " none")} style={{ background: c.color }}>{c.name}</span>
                        <span className="n">{list.length}</span>
                      </header>
                      <div className="bs-col-body">
                        {list.map((r) => (
                          <div key={r.id} className="bs-kcard" role="button" tabIndex={0} draggable
                            onDragStart={(e) => { e.dataTransfer.setData("x-mo-row", r.id); e.dataTransfer.effectAllowed = "move"; }}
                            onClick={() => setOpenRow(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenRow(r.id); } }}>
                            <b>{titleField && cellText(titleField, r.cells[titleField.id] ?? null) || "Без названия"}</b>
                            {data.fields.slice(1).filter((f) => f.id !== gf.id && !isEmpty(r.cells[f.id])).slice(0, 4).map((f) => (
                              <span key={f.id} className="bs-kv"><Val f={f} v={r.cells[f.id] ?? null} noteTitle={noteTitle} /></span>
                            ))}
                          </div>
                        ))}
                      </div>
                      <button className="bs-col-add" onClick={() => { const x = addRow({ [gf.id]: c.id }); if (x) setOpenRow(x); }}><I.IPlus width={14} />Добавить</button>
                    </section>
                  );
                })}
              </div>
            );
          })()}

          <div className="bs-foot">
            {q ? `Найдено: ${rows.length} из ${data.rows.length}` : `${data.rows.length} ${plural(data.rows.length, "запись", "записи", "записей")}`}
          </div>

          {row && (
            <>
              <div className="bs-panel-scrim" onClick={() => setOpenRow(null)} />
              <aside className="bs-panel" role="dialog" aria-label="Запись">
                <header>
                  <button className="icon-btn" onClick={() => setOpenRow(null)} title="Закрыть (Esc)" aria-label="Закрыть запись"><I.IClose /></button>
                  <div className="bs-spacer" />
                  <button className="btn sm ghost danger" onClick={() => deleteRow(row.id)}><I.ITrash width={15} />Удалить запись</button>
                </header>
                {titleField && <TextIn className="bs-ptitle" value={String(row.cells[titleField.id] ?? "")} placeholder="Без названия" label="Название записи"
                  autoFocus={!row.cells[titleField.id]} onCommit={(v) => setCell(row.id, titleField.id, v)} />}
                <div className="bs-props">
                  {data.fields.slice(1).map((f) => {
                    const Ic = TYPE_ICON[f.type];
                    return (
                      <div key={f.id} className="bs-prop">
                        <button className="bs-prop-name" onClick={(e) => openPop({ kind: "field", fieldId: f.id }, e.currentTarget)}><Ic width={14} /><span>{f.name}</span></button>
                        <div className={"bs-prop-val t-" + f.type}><Cell {...cellProps(row, f)} /></div>
                      </div>
                    );
                  })}
                </div>
                <button className="btn sm ghost" style={{ alignSelf: "flex-start" }} onClick={(e) => openPop({ kind: "newField" }, e.currentTarget)}><I.IPlus width={15} />Добавить поле</button>
              </aside>
            </>
          )}
        </div>
      )}

      {pop && data && (
        <Popover r={pop.r} onClose={() => setPop(null)} wide={pop.kind === "field"}>
          {pop.kind === "options" && (() => {
            const f = data.fields.find((x) => x.id === pop.fieldId);
            const r = data.rows.find((x) => x.id === pop.rowId);
            if (!f || !r) return null;
            return <OptionPicker f={f} v={r.cells[f.id] ?? null} onChange={(v) => setCell(r.id, f.id, v)} onCreate={(name) => createOption(f.id, name, r.id)} onClose={() => setPop(null)} />;
          })()}
          {pop.kind === "note" && (
            <NotePickerPop value={(data.rows.find((x) => x.id === pop.rowId)?.cells[pop.fieldId] as string | null) ?? null}
              onPick={(nid) => { setCell(pop.rowId, pop.fieldId, nid); setPop(null); }} />
          )}
          {pop.kind === "newField" && (
            <div className="bs-menu" role="menu" aria-label="Тип нового поля">
              <div className="bs-menu-h">Новое поле</div>
              {FIELD_TYPES.map((t) => {
                const Ic = TYPE_ICON[t.type];
                return <button key={t.type} role="menuitem" onClick={() => { const fid = addField(t.type); if (fid) setPop({ kind: "field", fieldId: fid, r: pop.r }); }}><Ic width={15} />{t.name}</button>;
              })}
            </div>
          )}
          {pop.kind === "field" && (() => {
            const f = data.fields.find((x) => x.id === pop.fieldId);
            if (!f) return null;
            const isTitle = f.id === data.fields[0].id;
            const idx = data.fields.indexOf(f);
            const sorted = vs?.sort?.field === f.id ? vs.sort.dir : null;
            return (
              <div className="bs-menu bs-fmenu">
                <TextIn className="input" value={f.name} label="Название поля" autoFocus selectAll onCommit={(v) => { if (v.trim()) patchField(f.id, { name: v.trim().slice(0, 120) }); }} />
                {!isTitle && (
                  <>
                    <div className="bs-menu-h">Тип</div>
                    <div className="bs-types">
                      {FIELD_TYPES.map((t) => {
                        const Ic = TYPE_ICON[t.type];
                        return <button key={t.type} aria-pressed={f.type === t.type} onClick={() => changeType(f.id, t.type)}><Ic width={14} />{t.name}</button>;
                      })}
                    </div>
                  </>
                )}
                {(f.type === "select" || f.type === "multi") && (
                  <>
                    <div className="bs-menu-h">Варианты</div>
                    <div className="bs-opts">
                      {(f.options ?? []).map((o) => (
                        <div key={o.id} className="bs-opt">
                          <button className="bs-swatch" style={{ background: o.color }} title="Другой цвет" aria-label={`Цвет «${o.name}»`}
                            onClick={() => patchField(f.id, { options: f.options!.map((x) => (x.id === o.id ? { ...x, color: OPTION_COLORS[(OPTION_COLORS.indexOf(x.color) + 1) % OPTION_COLORS.length] } : x)) })} />
                          <TextIn className="bs-opt-in" value={o.name} label="Название варианта" onCommit={(v) => { if (v.trim()) patchField(f.id, { options: f.options!.map((x) => (x.id === o.id ? { ...x, name: v.trim().slice(0, 120) } : x)) }); }} />
                          <button className="icon-btn" title="Удалить вариант" aria-label={`Удалить «${o.name}»`} onClick={() => update((b) => ({
                            ...b,
                            fields: b.fields.map((x) => (x.id === f.id ? { ...x, options: (x.options ?? []).filter((y) => y.id !== o.id) } : x)),
                            rows: b.rows.map((r) => {
                              const v = r.cells[f.id];
                              if (v === o.id) return { ...r, cells: { ...r.cells, [f.id]: null } };
                              if (Array.isArray(v) && v.includes(o.id)) return { ...r, cells: { ...r.cells, [f.id]: v.filter((y) => y !== o.id) } };
                              return r;
                            }),
                          }))}><I.IClose width={14} /></button>
                        </div>
                      ))}
                      <button className="bs-menu-btn" onClick={() => createOption(f.id, `Вариант ${(f.options?.length ?? 0) + 1}`)}><I.IPlus width={14} />Вариант</button>
                    </div>
                  </>
                )}
                <hr />
                <button className="bs-menu-btn" aria-pressed={sorted === "asc"} onClick={() => { setViewOpt(view, { sort: sorted === "asc" ? null : { field: f.id, dir: "asc" } }); setPop(null); }}>↑ Сортировать по возрастанию</button>
                <button className="bs-menu-btn" aria-pressed={sorted === "desc"} onClick={() => { setViewOpt(view, { sort: sorted === "desc" ? null : { field: f.id, dir: "desc" } }); setPop(null); }}>↓ Сортировать по убыванию</button>
                {f.type === "select" && view === "kanban" && vs?.groupBy !== f.id && (
                  <button className="bs-menu-btn" onClick={() => { setViewOpt("kanban", { groupBy: f.id }); setPop(null); }}><I.IKanban width={14} />Колонки канбана по этому полю</button>
                )}
                {!isTitle && (
                  <>
                    <div className="bs-row2">
                      <button className="bs-menu-btn" disabled={idx <= 1} onClick={() => moveField(f.id, -1)}>← Левее</button>
                      <button className="bs-menu-btn" disabled={idx >= data.fields.length - 1} onClick={() => moveField(f.id, 1)}>Правее →</button>
                    </div>
                    <hr />
                    <button className="bs-menu-btn danger" onClick={() => deleteField(f.id)}><I.ITrash width={14} />Удалить поле</button>
                  </>
                )}
              </div>
            );
          })()}
        </Popover>
      )}

      {msg && (
        <div className="board-msg err" role="status">
          {msg.text}
          {msg.actions?.map((a) => <button key={a.label} className="btn sm" onClick={a.run}>{a.label}</button>)}
          {!msg.actions && <button className="icon-btn" aria-label="Скрыть" onClick={() => setMsg(null)}><I.IClose /></button>}
        </div>
      )}
    </>
  );
}

function groupField(b: BaseData, vs: BaseData["views"]["kanban"] | undefined) {
  return b.fields.find((f) => f.id === vs?.groupBy && f.type === "select") ?? b.fields.find((f) => f.type === "select") ?? null;
}
function kanbanDefault(b: BaseData, vs: BaseData["views"]["kanban"] | undefined): Row["cells"] {
  const gf = groupField(b, vs);
  return gf?.options?.[0] ? { [gf.id]: gf.options[0].id } : {};
}

function Empty({ q, onAdd }: { q: string; onAdd: () => void }) {
  return q
    ? <div className="bs-empty">Ничего не нашлось по запросу «{q}».</div>
    : <div className="bs-empty">Записей пока нет. <button className="btn sm" onClick={onAdd}><I.IPlus width={14} />Добавить первую</button></div>;
}

/** Поле ввода: правка уходит сразу, Esc возвращает значение, каким оно было до правки. */
function TextIn({ value, onCommit, className, placeholder, label, inputMode, autoFocus, selectAll }: {
  value: string; onCommit: (v: string) => void; className?: string; placeholder?: string; label: string;
  inputMode?: "decimal" | "url" | "text"; autoFocus?: boolean; selectAll?: boolean;
}) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  const start = useRef(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!focused.current) setV(value); }, [value]);
  // Фокус после отрисовки: окно могло открыться из кнопки, которая в этот момент исчезает.
  useEffect(() => {
    if (!autoFocus) return;
    const raf = requestAnimationFrame(() => { ref.current?.focus(); if (selectAll) ref.current?.select(); });
    return () => cancelAnimationFrame(raf);
  }, [autoFocus, selectAll]);
  return (
    <input ref={ref} className={className} value={v} placeholder={placeholder} aria-label={label} inputMode={inputMode} maxLength={LIMITS.text}
      onFocus={(e) => { focused.current = true; start.current = value; if (selectAll) e.currentTarget.select(); }}
      onBlur={() => { focused.current = false; }}
      onChange={(e) => { setV(e.target.value); onCommit(e.target.value); }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { setV(start.current); onCommit(start.current); e.currentTarget.blur(); }
      }} />
  );
}

function Cell({ f, v, onChange, onPick, onOpenNote, noteTitle, first }: {
  f: Field; v: CellValue; onChange: (v: CellValue) => void; onPick: (el: Element) => void; onOpenNote: (id: string) => void;
  noteTitle: (id: string) => string | undefined; first?: boolean;
}) {
  switch (f.type) {
    case "text":
      return <TextIn className={"bs-in" + (first ? " b" : "")} value={v === null ? "" : String(v)} label={f.name} placeholder={first ? "Без названия" : ""} onCommit={onChange} />;
    case "number":
      return <NumberIn v={typeof v === "number" ? v : null} label={f.name} onChange={onChange} />;
    case "date":
      return <input className="bs-in" type="date" value={typeof v === "string" ? v : ""} aria-label={f.name} onChange={(e) => onChange(e.target.value || null)} />;
    case "check":
      return <label className="bs-check"><input type="checkbox" checked={v === true} onChange={(e) => onChange(e.target.checked)} /><span className="sr-only">{f.name}</span></label>;
    case "url": {
      const href = typeof v === "string" ? safeUrl(v) : null;
      return (
        <span className="bs-url">
          <TextIn className="bs-in" value={typeof v === "string" ? v : ""} label={f.name} inputMode="url" onCommit={(x) => onChange(x || null)} />
          {href && <a href={href} target="_blank" rel="noopener noreferrer" title="Открыть ссылку" aria-label="Открыть ссылку"><I.IOpen width={14} /></a>}
        </span>
      );
    }
    case "select": case "multi": {
      const ids = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
      const opts = ids.map((x) => f.options?.find((o) => o.id === x)).filter(Boolean) as Option[];
      return (
        <button className="bs-pick" onClick={(e) => onPick(e.currentTarget)} aria-label={`${f.name}: ${opts.map((o) => o.name).join(", ") || "не выбрано"}`}>
          {opts.map((o) => <span key={o.id} className="bs-chip" style={{ background: o.color }}>{o.name}</span>)}
        </button>
      );
    }
    case "note": {
      const t = typeof v === "string" && v ? noteTitle(v) : undefined;
      return (
        <span className="bs-notecell">
          {typeof v === "string" && v ? (
            t ? <button className="bs-notechip" onClick={() => onOpenNote(v)} title="Открыть заметку"><I.INote width={13} />{t}</button>
              : <span className="bs-notechip gone">Заметка удалена</span>
          ) : null}
          <button className="bs-pick" onClick={(e) => onPick(e.currentTarget)} aria-label={`${f.name}: выбрать заметку`} />
        </span>
      );
    }
  }
}

function NumberIn({ v, label, onChange }: { v: number | null; label: string; onChange: (v: CellValue) => void }) {
  const [s, setS] = useState(v === null ? "" : String(v));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setS(v === null ? "" : String(v)); }, [v]);
  const bad = s.trim() !== "" && !isFinite(parseFloat(s.replace(/\s/g, "").replace(",", ".")));
  return (
    <input className={"bs-in num" + (bad ? " bad" : "")} value={focused.current ? s : v === null ? "" : v.toLocaleString("ru-RU")} inputMode="decimal" aria-label={label} aria-invalid={bad || undefined}
      onFocus={() => { focused.current = true; setS(v === null ? "" : String(v)); }}
      onBlur={() => { focused.current = false; setS(v === null ? "" : String(v)); }}
      onChange={(e) => {
        setS(e.target.value);
        const t = e.target.value.replace(/\s/g, "").replace(",", ".");
        if (!t) onChange(null);
        else if (isFinite(parseFloat(t)) && /^-?\d*\.?\d*$/.test(t)) onChange(parseFloat(t));
      }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

/** Значение только для чтения (карточки, канбан). */
function Val({ f, v, noteTitle }: { f: Field; v: CellValue; noteTitle: (id: string) => string | undefined }) {
  if (f.type === "select" || f.type === "multi") {
    const ids = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
    return <span className="bs-chips">{ids.map((x) => f.options?.find((o) => o.id === x)).filter(Boolean).map((o) => <span key={o!.id} className="bs-chip" style={{ background: o!.color }}>{o!.name}</span>)}</span>;
  }
  if (f.type === "check") return <span>{v ? "✓ " + f.name : ""}</span>;
  if (f.type === "number" && typeof v === "number") return <span>{v.toLocaleString("ru-RU")}</span>;
  if (f.type === "date" && typeof v === "string") return <span>{fmtDate(v)}</span>;
  if (f.type === "note" && typeof v === "string") return <span className="bs-noteval"><I.INote width={13} />{noteTitle(v) ?? "Заметка удалена"}</span>;
  if (f.type === "url" && typeof v === "string") return <span className="bs-urlval">{v.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}</span>;
  return <span className="bs-textval">{String(v ?? "")}</span>;
}

function Popover({ r, onClose, children, wide }: { r: DOMRect; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const w = wide ? 300 : 260;
  const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
  const below = r.bottom < innerHeight * 0.6;
  const style: React.CSSProperties = below
    ? { left, top: r.bottom + 4, width: w, maxHeight: innerHeight - r.bottom - 16 }
    : { left, bottom: innerHeight - r.top + 4, width: w, maxHeight: r.top - 16 };
  return (
    <>
      <div className="bs-pop-scrim" onMouseDown={onClose} />
      <div className="bs-pop" style={style}>{children}</div>
    </>
  );
}

function OptionPicker({ f, v, onChange, onCreate, onClose }: { f: Field; v: CellValue; onChange: (v: CellValue) => void; onCreate: (name: string) => string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const multi = f.type === "multi";
  const ids = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  const list = (f.options ?? []).filter((o) => fold(o.name).includes(fold(q.trim())));
  const exact = (f.options ?? []).find((o) => fold(o.name) === fold(q.trim()));
  const toggle = (oid: string) => {
    if (multi) onChange(ids.includes(oid) ? ids.filter((x) => x !== oid) : [...ids, oid]);
    else { onChange(ids[0] === oid ? null : oid); onClose(); }
  };
  return (
    <div className="bs-menu" role="listbox" aria-label={f.name} aria-multiselectable={multi || undefined}>
      <input className="input" autoFocus value={q} placeholder={f.options?.length ? "Найти или создать" : "Новый вариант"} aria-label="Найти или создать вариант" onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && q.trim()) {
            if (exact) toggle(exact.id); else { onCreate(q); if (!multi) onClose(); }
            setQ("");
          }
        }} />
      {list.map((o) => (
        <button key={o.id} role="option" aria-selected={ids.includes(o.id)} onClick={() => toggle(o.id)}>
          <span className="bs-chip" style={{ background: o.color }}>{o.name}</span>
          {ids.includes(o.id) && <span className="bs-tick">✓</span>}
        </button>
      ))}
      {q.trim() && !exact && <button onClick={() => { onCreate(q); setQ(""); if (!multi) onClose(); }}><I.IPlus width={14} />Создать «{q.trim()}»</button>}
      {!list.length && !q.trim() && <p className="bs-menu-note">Вариантов пока нет — напишите первый.</p>}
      {ids.length > 0 && <button className="bs-menu-btn" onClick={() => { onChange(null); if (!multi) onClose(); }}>Очистить</button>}
    </div>
  );
}

function NotePickerPop({ value, onPick }: { value: string | null; onPick: (id: string | null) => void }) {
  const ws = useWs();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const term = fold(q.trim());
  const list = ws.tree.notes.filter((n) => fold(n.title).includes(term)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 30);
  const exact = ws.tree.notes.some((n) => fold(n.title) === term);
  async function create() {
    if (!q.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api<{ id: string }>("/api/notes/resolve", { body: { title: q.trim() } });
      await ws.refresh();
      onPick(r.id);
    } catch (e) { ws.toast((e as Error).message); setBusy(false); }
  }
  return (
    <div className="bs-menu" role="listbox" aria-label="Заметка">
      <input className="input" autoFocus value={q} placeholder="Найти заметку" aria-label="Найти заметку" onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { if (list[0] && (exact || !q.trim())) onPick(list[0].id); else void create(); } }} />
      {list.map((n) => (
        <button key={n.id} role="option" aria-selected={n.id === value} onClick={() => onPick(n.id)}><I.INote width={14} /><span className="t">{n.title}</span>{n.id === value && <span className="bs-tick">✓</span>}</button>
      ))}
      {q.trim() && !exact && <button onClick={() => void create()} disabled={busy}><I.IPlus width={14} />Создать заметку «{q.trim()}»</button>}
      {value && <button className="bs-menu-btn" onClick={() => onPick(null)}>Убрать ссылку</button>}
    </div>
  );
}

/** Новая база: шаблон или папка заметок. */
export function NewBaseDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (title: string, from: BaseTemplate | { folderId: string }) => void }) {
  const ws = useWs();
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState("");
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const folders = ws.tree.folders
    .map((f) => ({ ...f, n: ws.tree.notes.filter((x) => x.folderId === f.id).length }))
    .filter((f) => f.n > 0).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const name = (fallback: string) => title.trim() || fallback;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog tpl-dialog" role="dialog" aria-modal="true" aria-labelledby="nb-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="nb-h">Новая таблица-база</h2>
        <p>Записи с полями: смотрите таблицей, карточками или канбаном.</p>
        <label className="field" style={{ marginBottom: 14 }}><span>Название</span>
          <input className="input" autoFocus value={title} maxLength={200} placeholder="Например, Бренды" onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") onCreate(name("Новая база"), "empty"); }} />
        </label>
        <div className="tpl-grid nb-grid">
          {BASE_TEMPLATES.map((t) => (
            <button key={t.id} className="tpl" onClick={() => onCreate(name(t.id === "empty" ? "Новая база" : t.name), t.id)}>
              <b>{t.name}</b><small>{t.hint}</small>
            </button>
          ))}
        </div>
        {folders.length > 0 && (
          <div className="nb-from">
            <b>Из папки заметок</b>
            <small>Каждая заметка папки станет записью со ссылкой на неё.</small>
            <div className="nb-row">
              <select className="input" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Папка с заметками">
                <option value="">Выберите папку</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name} — {f.n} {plural(f.n, "заметка", "заметки", "заметок")}</option>)}
              </select>
              <button className="btn primary" disabled={!folder} onClick={() => onCreate(name(folders.find((f) => f.id === folder)?.name ?? "База"), { folderId: folder })}>Создать</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
