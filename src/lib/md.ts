/** Разбор заметок: ссылки [[...]], теги #тег, переименование ссылок. Работает и на сервере, и в браузере. */

const FENCE = /```[\s\S]*?(```|$)|~~~[\s\S]*?(~~~|$)/g;
const INLINE_CODE = /`[^`\n]*`/g;

/** Текст без блоков кода — в коде ссылки и теги не считаются. */
export function stripCode(md: string) {
  return md.replace(FENCE, " ").replace(INLINE_CODE, " ");
}

export const WIKILINK = /(!?)\[\[([^\[\]|#\n]+)(#[^\[\]|\n]*)?(?:\|([^\[\]\n]*))?\]\]/g;

export type WikiLink = { target: string; heading?: string; alias?: string; embed: boolean };

export function parseLinks(md: string): WikiLink[] {
  const out: WikiLink[] = [];
  for (const m of stripCode(md).matchAll(WIKILINK)) {
    const target = m[2].trim();
    if (!target) continue;
    out.push({ target, heading: m[3]?.slice(1).trim() || undefined, alias: m[4]?.trim() || undefined, embed: m[1] === "!" });
  }
  return out;
}

/** Уникальные цели ссылок в нижнем регистре — для таблицы note_links. */
export function linkTargets(md: string): string[] {
  return [...new Set(parseLinks(md).map((l) => normTitle(l.target)))];
}

// Тег: # сразу перед словом, в начале строки или после пробела/скобки; хотя бы одна буква (#1 — не тег).
export const TAG = /(^|[\s(])#([\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/gu;

export function parseTags(md: string): string[] {
  const out = new Set<string>();
  for (const m of stripCode(md).matchAll(TAG)) out.add(m[2].toLowerCase().replace(/\/+$/, ""));
  return [...out].filter(Boolean);
}

export function normTitle(t: string) {
  return t.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Название заметки: без запрещённых в ссылках символов, не пустое, до 200 знаков. */
export function cleanTitle(t: string) {
  return t.replace(/[\[\]|#^\\/:\n\r\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Переименовать ссылки [[Старое]], [[Старое#раздел]], [[Старое|текст]] → новое название. Код не трогаем. */
export function renameLinks(md: string, oldTitle: string, newTitle: string): string {
  const re = new RegExp(`(!?\\[\\[)\\s*${escapeRe(oldTitle.trim())}\\s*((?:#[^\\[\\]|\\n]*)?(?:\\|[^\\[\\]\\n]*)?\\]\\])`, "gi");
  // Разбиваем на код и не-код, заменяем только вне кода.
  const parts: string[] = [];
  let last = 0;
  const codeRe = new RegExp(`${FENCE.source}|${INLINE_CODE.source}`, "g");
  for (const m of md.matchAll(codeRe)) {
    parts.push(md.slice(last, m.index).replace(re, `$1${newTitle}$2`));
    parts.push(m[0]);
    last = m.index! + m[0].length;
  }
  parts.push(md.slice(last).replace(re, `$1${newTitle}$2`));
  return parts.join("");
}

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

/** Название ежедневной заметки: «15 декабря 2026». */
export function dailyTitle(d = new Date()) {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Короткий текст заметки без разметки — для карточек и поиска. */
export function plainExcerpt(md: string, max = 160) {
  const s = stripCode(md)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/!?\[\[([^\]|#]+)(#[^\]|]*)?(\|([^\]]*))?\]\]/g, (_m, t, _h, _a, alias) => alias || t)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, "")
    .replace(/^\s*([-*+>]|\d+\.)\s+/gm, "")
    .replace(/[*_~=]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}
