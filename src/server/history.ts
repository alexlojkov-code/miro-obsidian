import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { BoardScene } from "@/db/schema";
import { HttpError, newId } from "./api";
import { noteIdFromUrl } from "@/lib/note-url";

const { versions, shares, notes, boards, boardFiles } = schema;
type Kind = "note" | "board";

/** Новый снимок «до правки» — не чаще раза в 10 минут; храним последние 50 (заметки) и 20 (доски и базы). */
const GAP = 10 * 60_000;
const KEEP: Record<Kind, number> = { note: 50, board: 20 };

function isEmptyDoc(kind: Kind, data: { content?: string; scene?: BoardScene }) {
  if (kind === "note") return !data.content?.trim();
  const s = data.scene;
  return !s || (s.kind === "base" ? !s.base?.rows.length && (s.base?.fields.length ?? 0) <= 1 : !s.elements.length && !s.skeleton?.length);
}

export async function snapshot(userId: string, kind: Kind, docId: string, title: string, data: { content?: string; scene?: BoardScene }, reason: "edit" | "restore" = "edit") {
  if (isEmptyDoc(kind, data)) return;
  // История не должна мешать сохранению: при сбое правка всё равно записывается.
  // Перед возвратом версии (restore) сбой важен — без снимка текущий вид пропал бы, поэтому там ошибка идёт дальше.
  if (reason === "edit") {
    try { await writeSnapshot(userId, kind, docId, title, data, reason); } catch (e) { console.error("history snapshot failed", e); }
    return;
  }
  await writeSnapshot(userId, kind, docId, title, data, reason);
}

async function writeSnapshot(userId: string, kind: Kind, docId: string, title: string, data: { content?: string; scene?: BoardScene }, reason: "edit" | "restore") {
  if (reason === "edit") {
    const [last] = await db.select({ at: versions.createdAt }).from(versions).where(eq(versions.docId, docId)).orderBy(desc(versions.createdAt)).limit(1);
    if (last && Date.now() - last.at.getTime() < GAP) return;
  }
  await db.insert(versions).values({ id: newId(), userId, kind, docId, title, data, reason });
  const old = await db.select({ id: versions.id }).from(versions).where(eq(versions.docId, docId)).orderBy(desc(versions.createdAt)).offset(KEEP[kind]);
  if (old.length) await db.delete(versions).where(inArray(versions.id, old.map((o) => o.id)));
}

export async function listVersions(userId: string, kind: Kind, docId: string) {
  return db.select({ id: versions.id, title: versions.title, reason: versions.reason, createdAt: versions.createdAt }).from(versions)
    .where(and(eq(versions.userId, userId), eq(versions.kind, kind), eq(versions.docId, docId))).orderBy(desc(versions.createdAt)).limit(100);
}

export async function getVersion(userId: string, id: string) {
  const [v] = await db.select().from(versions).where(and(eq(versions.id, id), eq(versions.userId, userId)));
  if (!v) throw new HttpError(404, "Версия не найдена");
  return v;
}

/** Документы и снимки удалённых навсегда — убрать вместе с ссылками. */
export async function forgetDocs(ids: string[]) {
  if (!ids.length) return;
  await db.delete(versions).where(inArray(versions.docId, ids));
  await db.delete(shares).where(inArray(shares.docId, ids));
}

// ─── Ссылки «только просмотр» ───

async function assertOwned(userId: string, kind: Kind, docId: string) {
  const t = kind === "note" ? notes : boards;
  const [d] = await db.select({ id: t.id }).from(t).where(and(eq(t.id, docId), eq(t.userId, userId), isNull(t.deletedAt)));
  if (!d) throw new HttpError(404, "Документ не найден");
}

export async function getShare(userId: string, kind: Kind, docId: string) {
  const [s] = await db.select({ token: shares.token, createdAt: shares.createdAt }).from(shares)
    .where(and(eq(shares.userId, userId), eq(shares.kind, kind), eq(shares.docId, docId)));
  return { share: s ?? null };
}

export async function createShare(userId: string, kind: Kind, docId: string) {
  await assertOwned(userId, kind, docId);
  const cur = await getShare(userId, kind, docId);
  if (cur.share) return cur;
  // 144 бита случайности: ссылку нельзя подобрать.
  const token = randomBytes(18).toString("base64url");
  await db.insert(shares).values({ token, userId, kind, docId }).onConflictDoNothing();
  return getShare(userId, kind, docId);
}

export async function deleteShare(userId: string, kind: Kind, docId: string) {
  await db.delete(shares).where(and(eq(shares.userId, userId), eq(shares.kind, kind), eq(shares.docId, docId)));
}

export type Shared =
  | { kind: "note"; title: string; content: string; updatedAt: Date }
  | { kind: "board"; title: string; scene: BoardScene; updatedAt: Date; files: { id: string; mimeType: string; dataURL: string }[]; cards: Record<string, { title: string; excerpt: string }> };

/** Документ по ссылке — без входа. Корзина и отключённая ссылка дают null. */
export async function readShared(token: string): Promise<Shared | null> {
  if (!/^[\w-]{20,40}$/.test(token)) return null;
  const [s] = await db.select().from(shares).where(eq(shares.token, token));
  if (!s) return null;
  if (s.kind === "note") {
    const [n] = await db.select({ title: notes.title, content: notes.content, updatedAt: notes.updatedAt }).from(notes)
      .where(and(eq(notes.id, s.docId), eq(notes.userId, s.userId), isNull(notes.deletedAt)));
    return n ? { kind: "note", ...n } : null;
  }
  const [b] = await db.select({ title: boards.title, scene: boards.scene, updatedAt: boards.updatedAt }).from(boards)
    .where(and(eq(boards.id, s.docId), eq(boards.userId, s.userId), isNull(boards.deletedAt)));
  if (!b) return null;
  const files = b.scene.kind === "base" ? [] : await db.select({ id: boardFiles.fileId, mimeType: boardFiles.mimeType, dataURL: boardFiles.dataUrl }).from(boardFiles).where(eq(boardFiles.boardId, s.docId));
  // Карточки заметок на доске и заметки в базе: только название и начало текста, и только заметки владельца.
  const ids = new Set<string>();
  if (b.scene.kind === "base") {
    const nf = b.scene.base?.fields.filter((f) => f.type === "note").map((f) => f.id) ?? [];
    for (const r of b.scene.base?.rows ?? []) for (const k of nf) { const v = r.cells[k]; if (typeof v === "string") ids.add(v); }
  } else {
    for (const el of b.scene.elements as { type?: string; link?: string; isDeleted?: boolean }[]) {
      const nid = el?.type === "embeddable" && !el.isDeleted ? noteIdFromUrl(el.link) : null;
      if (nid) ids.add(nid);
    }
  }
  const cards: Record<string, { title: string; excerpt: string }> = {};
  if (ids.size) {
    const rows = await db.select({ id: notes.id, title: notes.title, content: notes.content }).from(notes)
      .where(and(inArray(notes.id, [...ids].slice(0, 1000)), eq(notes.userId, s.userId), isNull(notes.deletedAt)));
    for (const r of rows) cards[r.id] = { title: r.title, excerpt: r.content.replace(/[#>*_`~\[\]|-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160) };
  }
  return { kind: "board", title: b.title, scene: b.scene, updatedAt: b.updatedAt, files, cards };
}
