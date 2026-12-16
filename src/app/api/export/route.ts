import { zipSync, strToU8 } from "fflate";
import { route } from "@/server/api";
import { exportAll } from "@/server/store";
import { baseToCsv } from "@/lib/base";

/** Всё одним ZIP: заметки — .md по папкам (открываются в Obsidian), доски — .excalidraw (открываются на excalidraw.com). */
export const GET = route(async ({ userId }) => {
  const d = await exportAll(userId);
  const byId = new Map(d.folders.map((f) => [f.id, f]));
  const pathOf = (fid: string | null) => {
    const parts: string[] = [];
    let cur = fid ? byId.get(fid) : undefined;
    for (let i = 0; cur && i < 50; i++) { parts.unshift(cur.name); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
    return parts.join("/");
  };
  const zip: Record<string, Uint8Array> = {};
  const put = (dir: string, name: string, ext: string, data: string) => {
    const safe = name.replace(/[\\/:*?"<>|]/g, " ").trim() || "Без названия";
    let p = (dir ? dir + "/" : "") + safe + ext;
    for (let i = 2; zip[p]; i++) p = (dir ? dir + "/" : "") + `${safe} ${i}${ext}`;
    zip[p] = strToU8(data);
  };
  for (const n of d.notes) put(pathOf(n.folderId), n.title, ".md", n.content);
  const noteTitle = (id: string) => d.notes.find((n) => n.id === id)?.title;
  for (const b of d.boards) {
    if (b.scene.kind === "base" && b.scene.base) { put(pathOf(b.folderId), b.title, ".csv", baseToCsv(b.scene.base, noteTitle)); continue; }
    const files: Record<string, unknown> = {};
    for (const f of d.files.filter((x) => x.boardId === b.id)) files[f.fileId] = { id: f.fileId, mimeType: f.mimeType, dataURL: f.dataUrl, created: f.createdAt.getTime() };
    put(pathOf(b.folderId), b.title, ".excalidraw", JSON.stringify({
      type: "excalidraw", version: 2, source: "miro-obsidian", elements: b.scene.elements,
      appState: { viewBackgroundColor: b.scene.appState?.viewBackgroundColor ?? "#F5F6F8" }, files,
    }));
  }
  const data = zipSync(zip, { level: 6 });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(new Blob([data as BlobPart]), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="miro-obsidian-${date}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
