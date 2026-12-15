"use client";
import { EditorSelection, EditorState, type Extension, RangeSetBuilder } from "@codemirror/state";
import { EditorView, ViewPlugin, Decoration, type DecorationSet, type ViewUpdate, WidgetType, keymap, placeholder, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentMore, indentLess } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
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

/** Ссылки, теги и галочки задач — по видимым строкам, вне кода. */
const live = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = this.build(u.view);
  }
  build(view: EditorView) {
    const b = new RangeSetBuilder<Decoration>();
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = view.state.doc.lineAt(pos);
        const marks: { from: number; to: number; deco: Decoration }[] = [];
        const task = TASK.exec(line.text);
        if (task && !inCode(view, line.from)) {
          const checked = task[2] !== " ";
          if (checked) marks.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-done-line" }) });
          const s = line.from + task[1].length;
          marks.push({ from: s, to: s + 3, deco: Decoration.replace({ widget: new TaskWidget(checked) }) });
        }
        for (const m of line.text.matchAll(WL)) {
          const s = line.from + m.index!;
          if (inCode(view, s)) continue;
          marks.push({ from: s, to: s + m[0].length, deco: Decoration.mark({ class: "cm-wikilink", attributes: { "data-wl": m[1].trim(), title: "⌘ или Ctrl + щелчок — открыть" } }) });
        }
        for (const m of line.text.matchAll(TAGRE)) {
          const s = line.from + m.index! + m[1].length;
          if (inCode(view, s)) continue;
          // # внутри [[ссылки#раздела]] — не тег
          if (marks.some((x) => x.from <= s && x.to > s)) continue;
          marks.push({ from: s, to: s + m[2].length, deco: Decoration.mark({ class: "cm-tag", attributes: { "data-tag": m[2] } }) });
        }
        marks.sort((a, b2) => a.from - b2.from || (a.to === a.from ? -1 : 1));
        for (const m of marks) b.add(m.from, m.to, m.deco);
        pos = line.to + 1;
      }
    }
    return b.finish();
  }
}, { decorations: (v) => v.decorations });

function wrap(mark: string) {
  return (view: EditorView) => {
    view.dispatch(view.state.changeByRange((r) => ({
      changes: [{ from: r.from, insert: mark }, { from: r.to, insert: mark }],
      range: EditorSelection.range(r.from + mark.length, r.to + mark.length),
    })));
    return true;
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

  const extensions: Extension[] = [
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    markdown({ base: markdownLanguage }),
    syntaxHighlighting(style),
    closeBrackets(),
    highlightSelectionMatches(),
    autocompletion({ override: [linkSource, tagSource], icons: false, activateOnTyping: true }),
    placeholder("Начните писать… [[ — ссылка на заметку, # — тег"),
    live,
    keymap.of([
      ...closeBracketsKeymap,
      ...completionKeymap,
      { key: "Mod-b", run: wrap("**") },
      { key: "Mod-i", run: wrap("*") },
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
