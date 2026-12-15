"use client";
import { useEffect, useRef, useState } from "react";
import { unzipSync, strFromU8 } from "fflate";
import { api } from "./api";
import { useWs } from "./Workspace";

type Item = { path: string; content: string };
const MAX_BATCH = 2_500_000;

/** Импорт: папка хранилища Obsidian, отдельные .md, .excalidraw или ZIP. Всё читается в браузере и уходит частями. */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const ws = useWs();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const dirRef = useRef<HTMLInputElement>(null);
  useEffect(() => { dirRef.current?.setAttribute("webkitdirectory", ""); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose, busy]);

  async function collect(files: FileList): Promise<Item[]> {
    const out: Item[] = [];
    for (const f of Array.from(files)) {
      const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      if (/\.zip$/i.test(f.name)) {
        const z = unzipSync(new Uint8Array(await f.arrayBuffer()));
        for (const [p, data] of Object.entries(z)) if (/\.(md|excalidraw(\.json)?)$/i.test(p)) out.push({ path: p, content: strFromU8(data) });
      } else if (/\.(md|excalidraw(\.json)?)$/i.test(f.name)) {
        out.push({ path, content: await f.text() });
      }
    }
    // Папка хранилища целиком: верхний уровень — само хранилище, его имя не нужно.
    const tops = new Set(out.map((i) => i.path.split("/")[0]));
    if (tops.size === 1 && out.every((i) => i.path.includes("/"))) for (const i of out) i.path = i.path.split("/").slice(1).join("/");
    return out.filter((i) => !i.path.split("/").some((p) => p.startsWith(".")));
  }

  async function run(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setError("");
    try {
      const items = await collect(files);
      if (!items.length) { setError("Не нашлось файлов .md или .excalidraw"); setBusy(false); return; }
      const total = { notes: 0, boards: 0, skipped: 0 };
      let batch: Item[] = [], size = 0, done = 0;
      const send = async () => {
        if (!batch.length) return;
        const r = await api<typeof total>("/api/import", { body: { files: batch } });
        total.notes += r.notes; total.boards += r.boards; total.skipped += r.skipped;
        done += batch.length; batch = []; size = 0;
        setProgress(`Загружено ${done} из ${items.length}`);
      };
      for (const it of items) {
        if (it.content.length > MAX_BATCH) { total.skipped++; continue; }
        if (size + it.content.length > MAX_BATCH || batch.length >= 200) await send();
        batch.push(it); size += it.content.length;
      }
      await send();
      await ws.refresh();
      ws.toast(`Импорт готов: заметок ${total.notes}, досок ${total.boards}${total.skipped ? `, пропущено ${total.skipped}` : ""}`);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="imp-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="imp-h">Импорт</h2>
        <p>Заметки из Obsidian (.md) сохранят папки, ссылки [[…]] и теги. Доски с excalidraw.com (.excalidraw) откроются как доски.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label className="btn primary" aria-disabled={busy}>
            Выбрать папку хранилища
            <input ref={dirRef} type="file" multiple hidden disabled={busy} onChange={(e) => void run(e.target.files)} />
          </label>
          <label className="btn" aria-disabled={busy}>
            Выбрать файлы или ZIP
            <input type="file" multiple accept=".md,.excalidraw,.json,.zip" hidden disabled={busy} onChange={(e) => void run(e.target.files)} />
          </label>
        </div>
        {progress && <p style={{ marginTop: 14 }} aria-live="polite">{progress}</p>}
        {error && <div className="form-error" role="alert" style={{ marginTop: 14 }}>{error}</div>}
        <div style={{ marginTop: 18, textAlign: "right" }}><button className="btn ghost" disabled={busy} onClick={onClose}>Закрыть</button></div>
      </div>
    </div>
  );
}
