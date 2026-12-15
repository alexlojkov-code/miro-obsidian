import MarkdownIt from "markdown-it";
import { normTitle } from "./md";

/**
 * Режим чтения. HTML пользователя выключен (html: false) — всё экранируется,
 * javascript:-ссылки markdown-it отбрасывает сам. Ссылки [[...]] и #теги — свои правила.
 */
const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

md.inline.ruler.before("link", "wikilink", (state, silent) => {
  const src = state.src;
  let pos = state.pos;
  const embed = src.charCodeAt(pos) === 0x21 /* ! */;
  if (embed) pos++;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
  const end = src.indexOf("]]", pos + 2);
  if (end < 0) return false;
  const inner = src.slice(pos + 2, end);
  if (!inner.trim() || /[\[\]\n]/.test(inner)) return false;
  if (!silent) {
    const [left, alias] = inner.split("|");
    const [target, heading] = left.split("#");
    const tok = state.push("wikilink", "a", 0);
    tok.meta = { target: target.trim(), heading: heading?.trim(), alias: alias?.trim(), embed };
  }
  state.pos = end + 2;
  return true;
});

md.inline.ruler.after("wikilink", "tag", (state, silent) => {
  const src = state.src;
  const pos = state.pos;
  if (src.charCodeAt(pos) !== 0x23 /* # */) return false;
  const prev = pos === 0 ? " " : src[pos - 1];
  if (!/[\s(]/.test(prev)) return false;
  const m = /^#([\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/u.exec(src.slice(pos));
  if (!m) return false;
  if (!silent) state.push("tag", "a", 0).meta = { tag: m[1] };
  state.pos += m[0].length;
  return true;
});

let exists: (title: string) => boolean = () => true;

md.renderer.rules.wikilink = (tokens, idx) => {
  const { target, heading, alias, embed } = tokens[idx].meta as { target: string; heading?: string; alias?: string; embed: boolean };
  const text = alias || (heading ? `${target} › ${heading}` : target);
  const cls = "wikilink" + (exists(target) ? "" : " missing");
  return `<a href="#" class="${cls}" data-title="${esc(target)}"${embed ? ' data-embed="1"' : ""}>${esc(text)}</a>`;
};
md.renderer.rules.tag = (tokens, idx) => {
  const { tag } = tokens[idx].meta as { tag: string };
  return `<a href="#" class="tag" data-tag="#${esc(tag)}">#${esc(tag)}</a>`;
};
const defaultLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
  const href = String(tokens[idx].attrGet("href") ?? "");
  if (/^https?:/i.test(href)) { tokens[idx].attrSet("target", "_blank"); tokens[idx].attrSet("rel", "noopener noreferrer"); }
  return defaultLinkOpen(tokens, idx, opts, env, self);
};

/** HTML заметки; checkbox получают data-task = порядковый номер задачи в тексте. */
export function renderNote(src: string, titleExists: (title: string) => boolean) {
  exists = titleExists;
  let n = 0;
  const html = md.render(src);
  exists = () => true;
  return html.replace(/<li>(\s*<p>)?\[( |x|X)\]\s?/g, (_m, p: string | undefined, c: string) => {
    const done = c !== " ";
    return `<li class="task${done ? " done" : ""}">${p ?? ""}<input type="checkbox" data-task="${n++}"${done ? " checked" : ""} aria-label="Задача"> `;
  });
}

/** Переключить n-ю задачу (- [ ] / - [x]) в исходном тексте. Код не считаем. */
export function toggleTask(src: string, n: number) {
  const lines = src.split("\n");
  let inFence = false, k = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^(\s*(?:[-*+]|\d+[.)])\s)\[( |x|X)\]/.exec(lines[i]);
    if (!m) continue;
    if (k++ === n) {
      const at = m[1].length + 1;
      lines[i] = lines[i].slice(0, at) + (m[2] === " " ? "x" : " ") + lines[i].slice(at + 1);
      return lines.join("\n");
    }
  }
  return src;
}

export { normTitle };
