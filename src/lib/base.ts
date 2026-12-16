/**
 * Таблица-база (как в Notion): поля, записи и три вида — таблица, карточки, канбан.
 * Хранится в таблице досок: scene = { kind: "base", elements: [], base: BaseData }.
 * Так базе бесплатно достаются папки, корзина, закрепление и поиск.
 */
export type FieldType = "text" | "number" | "select" | "multi" | "date" | "check" | "url" | "note";
export type Option = { id: string; name: string; color: string };
export type Field = { id: string; name: string; type: FieldType; options?: Option[] };
export type CellValue = string | number | boolean | string[] | null;
export type Row = { id: string; cells: Record<string, CellValue>; createdAt?: number };
export type ViewType = "table" | "cards" | "kanban";
export type BaseView = { type: ViewType; groupBy?: string | null; sort?: { field: string; dir: "asc" | "desc" } | null };
export type BaseData = { fields: Field[]; rows: Row[]; view: ViewType; views: Partial<Record<ViewType, BaseView>> };

export const FIELD_TYPES: { type: FieldType; name: string }[] = [
  { type: "text", name: "Текст" },
  { type: "number", name: "Число" },
  { type: "select", name: "Выбор одного" },
  { type: "multi", name: "Несколько меток" },
  { type: "date", name: "Дата" },
  { type: "check", name: "Флажок" },
  { type: "url", name: "Ссылка" },
  { type: "note", name: "Заметка" },
];

/** Цвета меток: светлый фон и тёмный текст, читаются в обеих темах. */
export const OPTION_COLORS = ["#E4E7EC", "#FFE58A", "#BDE7C9", "#FFC9B8", "#C9D7FF", "#E2D1F5", "#FFD8A8", "#C5ECEC"];

export const LIMITS = { fields: 60, rows: 5000, options: 100, text: 10_000 };

export const rid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14));

export function emptyBase(): BaseData {
  const title = { id: "title", name: "Название", type: "text" as const };
  return { fields: [title], rows: [], view: "table", views: {} };
}

const opt = (name: string, i: number): Option => ({ id: rid(), name, color: OPTION_COLORS[i % OPTION_COLORS.length] });

export type BaseTemplate = "empty" | "tasks" | "contacts" | "catalog";
export const BASE_TEMPLATES: { id: BaseTemplate; name: string; hint: string }[] = [
  { id: "empty", name: "Пустая", hint: "Только название — поля добавите сами" },
  { id: "tasks", name: "Задачи", hint: "Статус, срок, ответственный — откроется канбаном" },
  { id: "catalog", name: "Каталог", hint: "Бренды или товары: категория, цена, заметка" },
  { id: "contacts", name: "Контакты", hint: "Компания, телефон, сайт, где познакомились" },
];

export function baseFromTemplate(t: BaseTemplate): BaseData {
  const b = emptyBase();
  if (t === "tasks") {
    const st = ["Сделать", "В работе", "Готово"].map(opt);
    b.fields.push({ id: "status", name: "Статус", type: "select", options: st }, { id: "due", name: "Срок", type: "date" }, { id: "who", name: "Ответственный", type: "text" });
    b.rows = [
      { id: rid(), cells: { title: "Первая задача", status: st[0].id } },
      { id: rid(), cells: { title: "Задача в работе", status: st[1].id } },
    ];
    b.view = "kanban";
    b.views = { kanban: { type: "kanban", groupBy: "status" } };
  } else if (t === "catalog") {
    b.fields.push(
      { id: "cat", name: "Категория", type: "multi", options: ["Сок", "Нектар", "Напиток"].map(opt) },
      { id: "price", name: "Цена, сум", type: "number" },
      { id: "note", name: "Заметка", type: "note" },
      { id: "active", name: "В продаже", type: "check" },
    );
  } else if (t === "contacts") {
    b.fields.push(
      { id: "company", name: "Компания", type: "text" }, { id: "phone", name: "Телефон", type: "text" },
      { id: "site", name: "Сайт", type: "url" }, { id: "where", name: "Где познакомились", type: "text" },
    );
  }
  return b;
}

/** База из папки заметок: каждая заметка — запись со ссылкой на неё. */
export function baseFromNotes(list: { id: string; title: string }[]): BaseData {
  const b = emptyBase();
  b.fields.push({ id: "note", name: "Заметка", type: "note" }, { id: "cat", name: "Категория", type: "select", options: [] }, { id: "status", name: "Статус", type: "select", options: ["Идея", "В работе", "Готово"].map(opt) });
  b.rows = list.map((n) => ({ id: rid(), cells: { title: n.title, note: n.id } }));
  b.views = { kanban: { type: "kanban", groupBy: "status" } };
  return b;
}

/** Текстовое значение ячейки — для поиска, сортировки и CSV. */
export function cellText(f: Field, v: CellValue, noteTitle?: (id: string) => string | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  switch (f.type) {
    case "check": return v ? "да" : "";
    case "select": return f.options?.find((o) => o.id === v)?.name ?? "";
    case "multi": return Array.isArray(v) ? v.map((x) => f.options?.find((o) => o.id === x)?.name).filter(Boolean).join(", ") : "";
    case "note": return typeof v === "string" ? noteTitle?.(v) ?? "" : "";
    default: return String(v);
  }
}

/** CSV для выгрузки (Excel откроет: разделитель «;», BOM для кириллицы). */
export function baseToCsv(b: BaseData, noteTitle?: (id: string) => string | undefined): string {
  const esc = (s: string) => (/[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [b.fields.map((f) => esc(f.name)).join(";")];
  for (const r of b.rows) lines.push(b.fields.map((f) => esc(cellText(f, r.cells[f.id] ?? null, noteTitle))).join(";"));
  return "﻿" + lines.join("\r\n");
}

/** Ссылки записей на заметки — для «Ссылаются сюда». */
export function baseNoteIds(b: BaseData): string[] {
  const nf = b.fields.filter((f) => f.type === "note").map((f) => f.id);
  const out = new Set<string>();
  for (const r of b.rows) for (const k of nf) { const v = r.cells[k]; if (typeof v === "string" && v) out.add(v); }
  return [...out];
}
