"use client";
import { EditorSelection, EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import { renderNote } from "@/lib/render";
import { normTitle } from "@/lib/md";
import { EditorView, ViewPlugin, Decoration, type DecorationSet, type ViewUpdate, WidgetType, keymap, placeholder, drawSelection, showTooltip, type Tooltip } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentMore, indentLess } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, startCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { tags as t } from "@lezer/highlight";

const style = HighlightStyle.define([
  { tag: t.heading1, class: "cm-h1" },
  { tag: t.heading2, class: "cm-h2" },
  { tag: t.heading3, class: "cm-h3" },
  { tag: t.heading4, class: "cm-h4" },
  { tag: t.heading5, class: "cm-h5" },
  { tag: t.heading6, class: "cm-h6" },
  { tag: t.processingInstruction, class: "cm-mark" },
  { tag: t.strong, class: "cm-strong" },
  { tag: t.emphasis, class: "cm-em" },
  { tag: t.strikethrough, class: "cm-strike" },
  { tag: t.monospace, class: "cm-code" },
  { tag: t.quote, class: "cm-quote" },
  { tag: [t.url, t.link], class: "cm-url" },
]);

class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) { super(); }
  eq(o: TaskWidget) { return o.checked === this.checked; }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-task" + (this.checked ? " done" : "");
    el.setAttribute("role", "checkbox");
    el.setAttribute("aria-checked", String(this.checked));
    el.setAttribute("aria-label", this.checked ? "Отметить невыполненной" : "Отметить выполненной");
    return el;
  }
  ignoreEvent() { return false; }
}

const WL = /\[\[([^\[\]\n|#]+)(?:#[^\[\]\n|]*)?(?:\|[^\[\]\n]*)?\]\]/g;
const TAGRE = /(^|[\s(])(#[\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/gu;
const TASK = /^(\s*(?:[-*+]|\d+[.)])\s)\[( |x|X)\](?=\s|$)/;

function inCode(view: EditorView, pos: number) {
  let n: { name: string; parent: unknown } | null = syntaxTree(view.state).resolveInner(pos, 1);
  for (let i = 0; n && i < 8; i++) {
    if (/Code|CodeBlock|FencedCode|CodeText|InlineCode/.test(n.name)) return true;
    n = n.parent as { name: string; parent: unknown } | null;
  }
  return false;
}

class ListWidget extends WidgetType {
  constructor(readonly label: string, readonly level: number) { super(); }
  eq(o: ListWidget) { return o.label === this.label && o.level === this.level; }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-li-mark" + (this.label === "•" ? " dot" : "");
    el.style.width = `calc(var(--li-w) * ${this.label ? this.level + 1 : this.level})`;
    el.textContent = this.label === "•" ? "" : this.label;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
}
class HrWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const el = document.createElement("span"); el.className = "cm-hr"; return el; }
}
const HIDE = Decoration.replace({});
const HR = Decoration.replace({ widget: new HrWidget() });

const HEAD = /^(#{1,6})[ \t]+/;
const LIST = /^([ \t]*)([-*+]|\d+[.)])[ \t]+/;
const QUOTE = /^[ \t]*>[ \t]?/;
const HRULE = /^[ \t]*(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;

/** Строки, где сейчас курсор или выделение: в них разметка видна, чтобы её можно было править. */
function activeLines(view: EditorView) {
  const set = new Set<number>();
  if (!view.hasFocus) return set;
  for (const r of view.state.selection.ranges) {
    const a = view.state.doc.lineAt(r.from).number, z = view.state.doc.lineAt(r.to).number;
    for (let n = a; n <= z; n++) set.add(n);
  }
  return set;
}

type Mark = { from: number; to: number; deco: Decoration };

/** Живой просмотр, как в Obsidian: вне строки с курсором разметка прячется, текст выглядит оформленным.
 *  Плюс ссылки, теги и галочки задач — по видимым строкам, вне кода. */
const live = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = this.build(u.view);
  }
  build(view: EditorView) {
    const active = activeLines(view);
    const marks: Mark[] = [];
    const tree = syntaxTree(view.state);
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = view.state.doc.lineAt(pos);
        pos = line.to + 1;
        if (inCode(view, line.from)) continue;
        const text = line.text;
        const show = active.has(line.number);
        const lineMarks: Mark[] = [];
        const hide = (a: number, b: number) => { if (!show && b > a) lineMarks.push({ from: a, to: b, deco: HIDE }); };

        // Блоки: заголовок, цитата, разделитель, пункт списка.
        const h = HEAD.exec(text);
        const hr = !h && HRULE.test(text) && text.trim().length > 0;
        if (h) {
          lineMarks.push({ from: line.from, to: line.from, deco: Decoration.line({ class: `cm-hl cm-hl-${h[1].length}` }) });
          hide(line.from, line.from + h[0].length);
        } else if (hr) {
          if (!show) lineMarks.push({ from: line.from, to: line.to, deco: HR });
        } else {
          let off = 0;
          const q = QUOTE.exec(text);
          if (q) {
            lineMarks.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-bq" }) });
            hide(line.from, line.from + q[0].length);
            off = q[0].length;
          }
          const rest = text.slice(off);
          const li = LIST.exec(rest);
          if (li) {
            const ind = li[1].replace(/\t/g, "    ").length;
            const level = Math.min(6, Math.floor(ind / 2));
            const task = TASK.exec(rest);
            const prefix = task ? task[1].length : li[0].length;
            const label = task ? "" : /\d/.test(li[2]) ? li[2] : "•";
            lineMarks.push({ from: line.from, to: line.from, deco: Decoration.line({ class: task ? "cm-li cm-li-task" : "cm-li", attributes: { style: `--lvl:${level + 1}` } }) });
            if (!show) lineMarks.push({ from: line.from + off, to: line.from + off + prefix, deco: Decoration.replace({ widget: new ListWidget(label, level) }) });
            if (task) {
              const checked = task[2] !== " ";
              if (checked) lineMarks.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-done-line" }) });
              const s = line.from + off + task[1].length;
              lineMarks.push({ from: s, to: s + 3, deco: Decoration.replace({ widget: new TaskWidget(checked) }) });
            }
          }
        }

        // Ссылки [[…]]: вне строки с курсором — без скобок, с псевдонимом вместо адреса.
        const wl: { from: number; to: number }[] = [];
        for (const m of text.matchAll(WL)) {
          const s = line.from + m.index!, e = s + m[0].length;
          wl.push({ from: s, to: e });
          const bar = m[0].indexOf("|");
          const innerFrom = s + (bar > 0 && !show ? bar + 1 : 2), innerTo = e - 2;
          hide(s, innerFrom);
          lineMarks.push({ from: show ? s : innerFrom, to: show ? e : innerTo, deco: Decoration.mark({ class: "cm-wikilink", attributes: { "data-wl": m[1].trim(), "data-live": show ? "" : "1", title: show ? "⌘ или Ctrl + щелчок — открыть" : "Открыть заметку" } }) });
          hide(innerTo, e);
        }
        for (const m of text.matchAll(TAGRE)) {
          const s = line.from + m.index! + m[1].length;
          // # внутри [[ссылки#раздела]] — не тег
          if (wl.some((x) => x.from <= s && x.to > s)) continue;
          lineMarks.push({ from: s, to: s + m[2].length, deco: Decoration.mark({ class: "cm-tag", attributes: { "data-tag": m[2], "data-live": show ? "" : "1", title: show ? "⌘ или Ctrl + щелчок — все заметки с тегом" : "Все заметки с этим тегом" } }) });
        }

        // Строчная разметка: **жирный**, *курсив*, ~~зачёркнутый~~, `код`, [текст](адрес).
        if (!show) {
          tree.iterate({
            from: line.from, to: line.to,
            enter: (n) => {
              if (n.to <= line.from || n.from >= line.to) return;
              if (wl.some((x) => n.from < x.to && n.to > x.from)) return;
              if (n.name === "EmphasisMark" || n.name === "StrikethroughMark") hide(n.from, n.to);
              else if (n.name === "CodeMark" && n.node.parent?.name === "InlineCode") hide(n.from, n.to);
              else if (n.name === "Link" || n.name === "Image") {
                const marksIn: { from: number; to: number }[] = [];
                let url = "";
                for (let c = n.node.firstChild; c; c = c.nextSibling) {
                  if (c.name === "LinkMark") marksIn.push({ from: c.from, to: c.to });
                  if (c.name === "URL") url = view.state.sliceDoc(c.from, c.to);
                }
                // [ текст ] ( адрес ) → видим только «текст»
                if (marksIn.length >= 2 && url) {
                  hide(marksIn[0].from, marksIn[0].to);
                  lineMarks.push({ from: marksIn[0].to, to: marksIn[1].from, deco: Decoration.mark({ class: "cm-link", attributes: { "data-href": url, title: url } }) });
                  hide(marksIn[1].from, n.to);
                }
                return false;
              }
            },
          });
        }
        marks.push(...lineMarks);
      }
    }
    return Decoration.set(marks.map((m) => m.deco.range(m.from, m.to)), true);
  }
}, { decorations: (v) => v.decorations });

/** Таблицы: вне курсора — настоящая таблица, щелчок по ней возвращает исходный текст. */
class TableWidget extends WidgetType {
  constructor(readonly src: string, readonly exists: (t: string) => boolean) { super(); }
  eq(o: TableWidget) { return o.src === this.src; }
  toDOM() {
    const el = document.createElement("div");
    el.className = "cm-table-w reading";
    el.innerHTML = renderNote(this.src, this.exists); // markdown-it с html: false — ввод экранирован
    el.title = "Щёлкните, чтобы править таблицу";
    return el;
  }
  ignoreEvent() { return false; }
}
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
function findTables(state: EditorState) {
  const out: { from: number; to: number }[] = [];
  const doc = state.doc;
  let fence = false;
  for (let n = 1; n <= doc.lines; n++) {
    const t = doc.line(n).text;
    if (/^\s*(```|~~~)/.test(t)) { fence = !fence; continue; }
    if (fence || !t.includes("|") || n === doc.lines) continue;
    if (!SEP.test(doc.line(n + 1).text) || !doc.line(n + 1).text.includes("|") && !t.trim().startsWith("|")) continue;
    let e = n + 1;
    while (e + 1 <= doc.lines && doc.line(e + 1).text.includes("|") && doc.line(e + 1).text.trim()) e++;
    out.push({ from: doc.line(n).from, to: doc.line(e).to });
    n = e;
  }
  return out;
}
const focusFx = StateEffect.define<boolean>();
function tableField(exists: () => (t: string) => boolean) {
  type V = { decos: DecorationSet; focused: boolean };
  const build = (state: EditorState, focused: boolean): DecorationSet => {
    const sel = focused ? state.selection.ranges : [];
    const ex = exists();
    const decos = findTables(state)
      .filter((tb) => !sel.some((r) => r.to >= tb.from && r.from <= tb.to))
      .map((tb) => Decoration.replace({ widget: new TableWidget(state.sliceDoc(tb.from, tb.to), ex), block: true }).range(tb.from, tb.to));
    return Decoration.set(decos);
  };
  const field = StateField.define<V>({
    create: (state) => ({ decos: build(state, false), focused: false }),
    update: (v, tr) => {
      let focused = v.focused;
      for (const e of tr.effects) if (e.is(focusFx)) focused = e.value;
      if (tr.docChanged || tr.selection || focused !== v.focused) return { decos: build(tr.state, focused), focused };
      return v;
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
  });
  return [
    field,
    EditorView.focusChangeEffect.of((_s, focusing) => focusFx.of(focusing)),
  ];
}

/** Обернуть выделение разметкой или снять её, если она уже есть. */
function toggleWrap(view: EditorView, open: string, close = open) {
  const { state } = view;
  view.dispatch(state.changeByRange((r) => {
    const before = state.sliceDoc(r.from - open.length, r.from), after = state.sliceDoc(r.to, r.to + close.length);
    // «*» внутри «**жирного**» — это не курсив
    const doubled = open === "*" && (state.sliceDoc(r.from - 2, r.from) === "**" || state.sliceDoc(r.to, r.to + 2) === "**");
    if (before === open && after === close && !doubled) {
      return { changes: [{ from: r.from - open.length, to: r.from }, { from: r.to, to: r.to + close.length }], range: EditorSelection.range(r.from - open.length, r.to - open.length) };
    }
    const text = state.sliceDoc(r.from, r.to);
    if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
      return { changes: { from: r.from, to: r.to, insert: text.slice(open.length, text.length - close.length) }, range: EditorSelection.range(r.from, r.to - open.length - close.length) };
    }
    return { changes: [{ from: r.from, insert: open }, { from: r.to, insert: close }], range: EditorSelection.range(r.from + open.length, r.to + open.length) };
  }));
  view.focus();
  return true;
}

const BLOCK = /^([ \t]*)(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+)?/;
/** Поставить строкам выделения блочный префикс (заголовок, список…) или снять, если он уже такой. */
function toggleLinePrefix(view: EditorView, prefix: string) {
  const { state } = view;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) lines.add(n);
  const all = [...lines].every((n) => state.doc.line(n).text.replace(/^[ \t]*/, "").startsWith(prefix));
  const changes = [...lines].map((n) => {
    const line = state.doc.line(n);
    const m = BLOCK.exec(line.text)!;
    return { from: line.from + m[1].length, to: line.from + m[0].length, insert: all ? "" : prefix };
  });
  view.dispatch({ changes });
  view.focus();
  return true;
}

/** Панель над выделенным текстом: жирный, курсив, зачёркнутый, код, ссылка, заголовок, список. */
const BAR: { label: string; title: string; cls?: string; run: (v: EditorView) => boolean }[] = [
  { label: "Ж", title: "Жирный (⌘B)", cls: "b", run: (v) => toggleWrap(v, "**") },
  { label: "К", title: "Курсив (⌘I)", cls: "i", run: (v) => toggleWrap(v, "*") },
  { label: "З", title: "Зачёркнутый", cls: "s", run: (v) => toggleWrap(v, "~~") },
  { label: "‹›", title: "Код", cls: "c", run: (v) => toggleWrap(v, "`") },
  { label: "[[ ]]", title: "Сделать ссылкой на заметку", cls: "l", run: (v) => toggleWrap(v, "[[", "]]") },
  { label: "H", title: "Заголовок", cls: "h", run: (v) => toggleLinePrefix(v, "## ") },
  { label: "•", title: "Список", cls: "u", run: (v) => toggleLinePrefix(v, "- ") },
];
function selectionBar(state: EditorState): readonly Tooltip[] {
  const r = state.selection.main;
  if (r.empty || state.selection.ranges.length > 1) return [];
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  return [{
    pos: coarse ? r.to : r.from,
    above: !coarse, // на телефоне сверху системное меню — ставим панель снизу
    strictSide: false,
    arrow: false,
    create: (view) => {
      const dom = document.createElement("div");
      dom.className = "cm-selbar";
      dom.setAttribute("role", "toolbar");
      dom.setAttribute("aria-label", "Оформление текста");
      for (const b of BAR) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = b.label;
        btn.title = b.title;
        btn.setAttribute("aria-label", b.title);
        if (b.cls) btn.className = b.cls;
        btn.addEventListener("mousedown", (e) => e.preventDefault()); // не терять выделение
        btn.addEventListener("click", () => b.run(view));
        dom.append(btn);
      }
      return { dom };
    },
  }];
}
const selBarField = StateField.define<readonly Tooltip[]>({
  create: selectionBar,
  update: (v, tr) => (tr.docChanged || tr.selection ? selectionBar(tr.state) : v),
  provide: (f) => showTooltip.computeN([f], (st) => st.field(f)),
});

/** Меню по «/»: блоки без знания разметки. */
type SlashItem = { label: string; detail: string; prefix?: string; insert?: (indent: string) => { text: string; sel: number; selEnd?: number }; after?: (v: EditorView) => void };
const SLASH: SlashItem[] = [
  { label: "Заголовок", detail: "##", prefix: "## " },
  { label: "Заголовок крупный", detail: "#", prefix: "# " },
  { label: "Подзаголовок", detail: "###", prefix: "### " },
  { label: "Список", detail: "-", prefix: "- " },
  { label: "Нумерованный список", detail: "1.", prefix: "1. " },
  { label: "Задача", detail: "- [ ]", prefix: "- [ ] " },
  { label: "Цитата", detail: ">", prefix: "> " },
  { label: "Таблица", detail: "| |", insert: () => { const t = "| Колонка | Колонка |\n| --- | --- |\n|  |  |"; return { text: t, sel: 2, selEnd: 9 }; } },
  { label: "Разделитель", detail: "---", insert: () => ({ text: "---\n", sel: 4 }) },
  { label: "Код", detail: "```", insert: () => ({ text: "```\n\n```", sel: 4 }) },
  { label: "Ссылка на заметку", detail: "[[ ]]", insert: () => ({ text: "[[]]", sel: 2 }), after: (v) => startCompletion(v) },
];
function slashApply(item: SlashItem) {
  return (view: EditorView, _c: Completion, from: number, to: number) => {
    const slash = from - 1;
    const line = view.state.doc.lineAt(slash);
    const lead = view.state.sliceDoc(line.from, slash);
    // «/» в начале строки или сразу после маркера («- [ ] /…»): маркер заменяем выбранным блоком.
    const lm = BLOCK.exec(lead)!;
    const atStart = lm[0].length === lead.length;
    const start = line.from + lm[1].length;
    const prevLine = line.number > 1 ? view.state.doc.line(line.number - 1).text : "";
    if (item.prefix) {
      if (atStart) {
        // Пустая строка или строка с текстом после «/»: префикс ставим в начало строки.
        const m = BLOCK.exec(view.state.sliceDoc(to, line.to));
        const restFrom = to + (m && !m[1].length ? m[0].length : 0);
        view.dispatch({ changes: { from: start, to: restFrom, insert: item.prefix }, selection: { anchor: start + item.prefix.length } });
      } else {
        view.dispatch({ changes: { from: slash, to, insert: "\n" + item.prefix }, selection: { anchor: slash + 1 + item.prefix.length } });
      }
    } else if (item.insert) {
      const ins = item.insert(lead);
      // Таблице, разделителю и коду нужна пустая строка перед ними, иначе markdown прочитает их как продолжение абзаца.
      // Ссылка — внутри строки, как есть; остальное — отдельным блоком.
      const inline = item.label === "Ссылка на заметку";
      const needGap = !inline && (atStart ? prevLine.trim() !== "" : true);
      const pre = !needGap ? "" : atStart ? "\n" : "\n\n";
      const from = atStart && !inline ? start : slash;
      const at = from + pre.length;
      view.dispatch({ changes: { from, to, insert: pre + ins.text }, selection: { anchor: at + ins.sel, head: at + (ins.selEnd ?? ins.sel) } });
    }
    view.focus();
    item.after?.(view);
  };
}
function slashSource(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/(?:^|[\s(])\/[\p{L}\p{N}]*$/u);
  if (!m) return null;
  const slash = m.from + m.text.indexOf("/");
  if (inCode(ctx.view!, slash)) return null;
  return {
    from: slash + 1,
    options: SLASH.map((it, i) => ({ label: it.label, detail: it.detail, type: "slash", boost: -i, apply: slashApply(it) })),
    validFor: /^[\p{L}\p{N}]*$/u,
  };
}

export type CmHooks = {
  onChange: (doc: string) => void;
  onOpenLink: (title: string) => void;
  onTag: (tag: string) => void;
  titles: () => string[];
  tags: () => string[];
};

export function createEditor(parent: HTMLElement, doc: string, hooks: CmHooks): EditorView {
  const linkSource = (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/\[\[[^\[\]\n|#]*$/);
    if (!m) return null;
    return {
      from: m.from + 2,
      options: hooks.titles().map((title) => ({
        label: title, type: "text", detail: "заметка",
        apply: (view: EditorView, _c: unknown, from: number, to: number) => {
          const after = view.state.sliceDoc(to, to + 2);
          const ins = after === "]]" ? title : title + "]]";
          view.dispatch({ changes: { from, to, insert: ins }, selection: { anchor: from + title.length + 2 } });
        },
      })),
      validFor: /^[^\[\]\n|#]*$/,
    };
  };
  const tagSource = (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/(?:^|[\s(])#[\p{L}\p{N}_\-/]*$/u);
    if (!m) return null;
    const hash = m.from + m.text.indexOf("#");
    if (inCode(ctx.view!, hash)) return null;
    // «# » в начале строки — заголовок, не тег: подсказываем только после первой буквы.
    if (m.to - hash < 2) return null;
    return { from: hash + 1, options: hooks.tags().map((tag) => ({ label: tag, type: "keyword", detail: "тег" })), validFor: /^[\p{L}\p{N}_\-/]*$/u };
  };

  const exists = () => { const set = new Set(hooks.titles().map(normTitle)); return (t: string) => set.has(normTitle(t)); };
  const extensions: Extension[] = [
    tableField(exists),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    markdown({ base: markdownLanguage }),
    syntaxHighlighting(style),
    closeBrackets(),
    highlightSelectionMatches(),
    autocompletion({ override: [slashSource, linkSource, tagSource], icons: false, activateOnTyping: true }),
    selBarField,
    placeholder("Начните писать… / — меню блоков, [[ — ссылка на заметку, # — тег"),
    live,
    keymap.of([
      ...closeBracketsKeymap,
      ...completionKeymap,
      { key: "Mod-b", run: (v) => toggleWrap(v, "**") },
      { key: "Mod-i", run: (v) => toggleWrap(v, "*") },
      { key: "Tab", run: indentMore, shift: indentLess },
      ...searchKeymap,
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    EditorView.updateListener.of((u) => { if (u.docChanged) hooks.onChange(u.state.doc.toString()); }),
    EditorView.domEventHandlers({
      mousedown(e, view) {
        const el = e.target as HTMLElement;
        const task = el.closest(".cm-task");
        if (task) {
          e.preventDefault();
          const pos = view.posAtDOM(task);
          const ch = view.state.sliceDoc(pos + 1, pos + 2);
          view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: ch === " " ? "x" : " " } });
          return true;
        }
        const tw = el.closest<HTMLElement>(".cm-table-w");
        if (tw) {
          e.preventDefault();
          const a = el.closest<HTMLAnchorElement>("a.wikilink");
          if (a?.dataset.title) { hooks.onOpenLink(a.dataset.title); return true; }
          const ext = el.closest<HTMLAnchorElement>("a[href^='http']");
          if (ext) { window.open(ext.href, "_blank", "noopener"); return true; }
          view.dispatch({ selection: { anchor: view.posAtDOM(tw) } });
          view.focus();
          return true;
        }
        const lw = el.closest<HTMLElement>(".cm-wikilink");
        if (lw?.dataset.wl && lw.dataset.live === "1" && !e.shiftKey && e.button === 0) { e.preventDefault(); hooks.onOpenLink(lw.dataset.wl); return true; }
        const lt = el.closest<HTMLElement>(".cm-tag");
        if (lt?.dataset.tag && lt.dataset.live === "1" && !e.shiftKey && e.button === 0) { e.preventDefault(); hooks.onTag(lt.dataset.tag); return true; }
        const ln = el.closest<HTMLElement>(".cm-link");
        if (ln?.dataset.href && /^https?:\/\//i.test(ln.dataset.href) && e.button === 0 && !e.shiftKey) { e.preventDefault(); window.open(ln.dataset.href, "_blank", "noopener"); return true; }
        if (e.metaKey || e.ctrlKey) {
          const wl = el.closest<HTMLElement>(".cm-wikilink");
          if (wl?.dataset.wl) { e.preventDefault(); hooks.onOpenLink(wl.dataset.wl); return true; }
          const tg = el.closest<HTMLElement>(".cm-tag");
          if (tg?.dataset.tag) { e.preventDefault(); hooks.onTag(tg.dataset.tag); return true; }
        }
        return false;
      },
    }),
    EditorView.contentAttributes.of({ "aria-label": "Текст заметки", spellcheck: "true", autocapitalize: "sentences" }),
  ];
  return new EditorView({ parent, state: EditorState.create({ doc, extensions }) });
}
