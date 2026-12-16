import "server-only";
import { baseNoteIds } from "@/lib/base";
import { forgetDocs, snapshot } from "./history";
import { and, eq, isNull, isNotNull, inArray, sql, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import type { BoardScene } from "@/db/schema";
import { HttpError, newId } from "./api";
import { cleanTitle, linkTargets, normTitle, parseTags, renameLinks, stripCode } from "@/lib/md";
import { noteIdFromUrl, noteUrl } from "@/lib/note-url";

const { notes, boards, folders, noteLinks, noteTags, boardNotes, boardFiles } = schema;

// ─── Дерево ───

export async function getTree(userId: string) {
  const [f, n, b] = await Promise.all([
    db.select({ id: folders.id, name: folders.name, parentId: folders.parentId }).from(folders).where(eq(folders.userId, userId)),
    db.select({ id: notes.id, title: notes.title, folderId: notes.folderId, pinned: notes.pinned, updatedAt: notes.updatedAt })
      .from(notes).where(and(eq(notes.userId, userId), isNull(notes.deletedAt))),
    db.select({ id: boards.id, title: boards.title, folderId: boards.folderId, pinned: boards.pinned, updatedAt: boards.updatedAt, isBase: sql<boolean>`coalesce(${boards.scene}->>'kind' = 'base', false)` })
      .from(boards).where(and(eq(boards.userId, userId), isNull(boards.deletedAt))),
  ]);
  return { folders: f, notes: n, boards: b };
}

async function assertFolder(userId: string, folderId: string | null | undefined) {
  if (!folderId) return null;
  const [f] = await db.select({ id: folders.id }).from(folders).where(and(eq(folders.id, folderId), eq(folders.userId, userId)));
  if (!f) throw new HttpError(404, "Папка не найдена");
  return folderId;
}

// ─── Заметки ───

/** Свободное название: «Без названия», «Без названия 2», … */
export async function uniqueTitle(userId: string, base: string, excludeId?: string) {
  const clean = cleanTitle(base) || "Без названия";
  const rows = await db.select({ id: notes.id, title: notes.title }).from(notes)
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt), sql`lower(${notes.title}) like ${normTitle(clean).replace(/[%_\\]/g, "\\$&") + "%"}`));
  const taken = new Set(rows.filter((r) => r.id !== excludeId).map((r) => normTitle(r.title)));
  if (!taken.has(normTitle(clean))) return clean;
  for (let i = 2; ; i++) if (!taken.has(normTitle(`${clean} ${i}`))) return `${clean} ${i}`;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function indexNote(tx: Tx | typeof db, noteId: string, content: string) {
  await tx.delete(noteLinks).where(eq(noteLinks.noteId, noteId));
  await tx.delete(noteTags).where(eq(noteTags.noteId, noteId));
  const targets = linkTargets(content).slice(0, 500);
  const tags = parseTags(content).slice(0, 200);
  if (targets.length) await tx.insert(noteLinks).values(targets.map((target) => ({ noteId, target }))).onConflictDoNothing();
  if (tags.length) await tx.insert(noteTags).values(tags.map((tag) => ({ noteId, tag }))).onConflictDoNothing();
}

export async function createNote(userId: string, input: { title?: string; folderId?: string | null; content?: string }) {
  const folderId = await assertFolder(userId, input.folderId);
  const title = await uniqueTitle(userId, input.title ?? "Без названия");
  const id = newId();
  const content = input.content ?? "";
  await db.transaction(async (tx) => {
    await tx.insert(notes).values({ id, userId, folderId, title, content });
    await indexNote(tx, id, content);
  });
  return getNote(userId, id);
}

/** Открыть заметку по названию из ссылки [[...]] — или создать, если её ещё нет. */
export async function resolveNote(userId: string, title: string, folderId?: string | null) {
  const clean = cleanTitle(title);
  if (!clean) throw new HttpError(400, "Пустое название");
  const [n] = await db.select({ id: notes.id }).from(notes)
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt), sql`lower(${notes.title}) = ${normTitle(clean)}`));
  if (n) return { id: n.id, created: false };
  const created = await createNote(userId, { title: clean, folderId });
  return { id: created.note.id, created: true };
}

async function ownedNote(userId: string, id: string, opts: { deleted?: boolean } = {}) {
  const [n] = await db.select().from(notes).where(and(
    eq(notes.id, id), eq(notes.userId, userId), opts.deleted ? isNotNull(notes.deletedAt) : isNull(notes.deletedAt),
  ));
  if (!n) throw new HttpError(404, "Заметка не найдена");
  return n;
}

export async function getNote(userId: string, id: string) {
  const note = await ownedNote(userId, id);
  return { note, backlinks: await getBacklinks(userId, note.id, note.title) };
}

/** Кто ссылается на заметку: другие заметки (со строкой контекста) и доски с её карточкой. */
export async function getBacklinks(userId: string, noteId: string, title: string) {
  const fromNotes = await db.select({ id: notes.id, title: notes.title, content: notes.content }).from(noteLinks)
    .innerJoin(notes, eq(notes.id, noteLinks.noteId))
    .where(and(eq(noteLinks.target, normTitle(title)), eq(notes.userId, userId), isNull(notes.deletedAt), sql`${notes.id} <> ${noteId}`))
    .orderBy(desc(notes.updatedAt)).limit(100);
  const fromBoards = await db.select({ id: boards.id, title: boards.title }).from(boardNotes)
    .innerJoin(boards, eq(boards.id, boardNotes.boardId))
    .where(and(eq(boardNotes.noteId, noteId), eq(boards.userId, userId), isNull(boards.deletedAt))).limit(100);
  const needle = "[[" + title.toLowerCase();
  return {
    notes: fromNotes.map((n) => {
      const line = stripCode(n.content).split("\n").find((l) => l.toLowerCase().includes(needle)) ?? "";
      return { id: n.id, title: n.title, context: line.trim().slice(0, 220) };
    }),
    boards: fromBoards,
  };
}

export async function updateNote(userId: string, id: string, input: {
  title?: string; content?: string; folderId?: string | null; pinned?: boolean; version?: number;
}) {
  const cur = await ownedNote(userId, id);
  const editsText = input.title !== undefined || input.content !== undefined;
  if (editsText && input.version !== undefined && input.version !== cur.version) {
    throw new HttpError(409, "Заметку изменили на другом устройстве", { note: cur });
  }
  const patch: Partial<typeof notes.$inferInsert> = {};
  if (input.folderId !== undefined) patch.folderId = await assertFolder(userId, input.folderId);
  if (input.pinned !== undefined) patch.pinned = input.pinned;
  let renamed: { from: string; to: string } | null = null;
  if (input.title !== undefined) {
    const t = cleanTitle(input.title);
    if (!t) throw new HttpError(400, "Название не может быть пустым");
    if (normTitle(t) !== normTitle(cur.title)) {
      const free = await uniqueTitle(userId, t, id);
      if (normTitle(free) !== normTitle(t)) throw new HttpError(409, `Заметка «${t}» уже есть`);
    }
    if (t !== cur.title) { patch.title = t; renamed = { from: cur.title, to: t }; }
  }
  if (input.content !== undefined) patch.content = input.content;
  if (editsText) patch.version = cur.version + 1;
  if (input.content !== undefined && input.content !== cur.content) await snapshot(userId, "note", id, cur.title, { content: cur.content });
  if (Object.keys(patch).length === 0) return { note: cur, renamedIn: 0 };
  patch.updatedAt = new Date();

  let renamedIn = 0;
  await db.transaction(async (tx) => {
    await tx.update(notes).set(patch).where(eq(notes.id, id));
    if (input.content !== undefined) await indexNote(tx, id, input.content);
    if (renamed) {
      // Как в Obsidian: ссылки [[Старое]] в других заметках переписываются на новое название.
      const linking = await tx.select({ id: notes.id, content: notes.content, version: notes.version }).from(noteLinks)
        .innerJoin(notes, eq(notes.id, noteLinks.noteId))
        .where(and(eq(noteLinks.target, normTitle(renamed!.from)), eq(notes.userId, userId), isNull(notes.deletedAt)));
      for (const n of linking) {
        if (n.id === id) continue;
        const next = renameLinks(n.content, renamed!.from, renamed!.to);
        if (next === n.content) continue;
        await tx.update(notes).set({ content: next, version: n.version + 1, updatedAt: new Date() }).where(eq(notes.id, n.id));
        await indexNote(tx, n.id, next);
        renamedIn++;
      }
    }
  });
  const [note] = await db.select().from(notes).where(eq(notes.id, id));
  return { note, renamedIn };
}

export async function trashNote(userId: string, id: string) {
  await ownedNote(userId, id);
  await db.update(notes).set({ deletedAt: new Date() }).where(eq(notes.id, id));
}

// ─── Доски ───

const MAX_SCENE = 3_500_000;

function boardNoteIds(scene: BoardScene) {
  if (scene.kind === "base" && scene.base) return baseNoteIds(scene.base).slice(0, 1000);
  const ids = new Set<string>();
  for (const el of scene.elements as { type?: string; link?: string; isDeleted?: boolean }[]) {
    if (el?.type === "embeddable" && !el.isDeleted) {
      const nid = noteIdFromUrl(el.link);
      if (nid) ids.add(nid);
    }
  }
  // Карточки в заготовке (ещё не открытой доски): { customData: { noteCard: id } }.
  for (const el of (scene.skeleton ?? []) as { customData?: { noteCard?: unknown } }[]) {
    const nid = typeof el?.customData?.noteCard === "string" ? noteIdFromUrl(noteUrl(el.customData.noteCard)) : null;
    if (nid) ids.add(nid);
  }
  return [...ids].slice(0, 1000);
}

async function indexBoard(tx: Tx | typeof db, boardId: string, scene: BoardScene) {
  await tx.delete(boardNotes).where(eq(boardNotes.boardId, boardId));
  const ids = boardNoteIds(scene);
  if (ids.length) await tx.insert(boardNotes).values(ids.map((noteId) => ({ boardId, noteId }))).onConflictDoNothing();
}

export async function createBoard(userId: string, input: { title?: string; folderId?: string | null; scene?: BoardScene }) {
  const folderId = await assertFolder(userId, input.folderId);
  const title = cleanTitle(input.title ?? "") || "Новая доска";
  const scene = input.scene ?? { elements: [] };
  if (JSON.stringify(scene).length > MAX_SCENE) throw new HttpError(413, "Доска слишком большая");
  const id = newId();
  await db.transaction(async (tx) => {
    await tx.insert(boards).values({ id, userId, folderId, title, scene });
    await indexBoard(tx, id, scene);
  });
  return getBoard(userId, id);
}

async function ownedBoard(userId: string, id: string, opts: { deleted?: boolean } = {}) {
  const [b] = await db.select().from(boards).where(and(
    eq(boards.id, id), eq(boards.userId, userId), opts.deleted ? isNotNull(boards.deletedAt) : isNull(boards.deletedAt),
  ));
  if (!b) throw new HttpError(404, "Доска не найдена");
  return b;
}

export async function getBoard(userId: string, id: string) {
  const board = await ownedBoard(userId, id);
  const files = await db.select({ id: boardFiles.fileId, mimeType: boardFiles.mimeType, dataURL: boardFiles.dataUrl, created: boardFiles.createdAt })
    .from(boardFiles).where(eq(boardFiles.boardId, id));
  return { board, files };
}

export async function updateBoard(userId: string, id: string, input: {
  title?: string; scene?: BoardScene; folderId?: string | null; pinned?: boolean; version?: number; force?: boolean;
}) {
  const cur = await ownedBoard(userId, id);
  if (input.scene && !input.force && input.version !== undefined && input.version !== cur.version) {
    throw new HttpError(409, "Доску изменили на другом устройстве", { version: cur.version, updatedAt: cur.updatedAt });
  }
  const patch: Partial<typeof boards.$inferInsert> = {};
  if (input.folderId !== undefined) patch.folderId = await assertFolder(userId, input.folderId);
  if (input.pinned !== undefined) patch.pinned = input.pinned;
  if (input.title !== undefined) {
    const t = cleanTitle(input.title);
    if (!t) throw new HttpError(400, "Название не может быть пустым");
    patch.title = t;
  }
  if (input.scene) {
    // Холст не должен затереть базу, а база — холст.
    if ((cur.scene.kind === "base") !== (input.scene.kind === "base")) throw new HttpError(409, "Это другой тип документа — обновите страницу");
    if (JSON.stringify(input.scene).length > MAX_SCENE) throw new HttpError(413, "Доска слишком большая — уберите часть картинок");
    patch.scene = input.scene;
    patch.version = cur.version + 1;
    await snapshot(userId, "board", id, cur.title, { scene: cur.scene });
  }
  if (Object.keys(patch).length === 0) return { version: cur.version, title: cur.title };
  patch.updatedAt = new Date();
  await db.transaction(async (tx) => {
    await tx.update(boards).set(patch).where(eq(boards.id, id));
    if (input.scene) await indexBoard(tx, id, input.scene);
  });
  return { version: patch.version ?? cur.version, title: patch.title ?? cur.title };
}

const MAX_FILE = 3_000_000;

export async function addBoardFile(userId: string, boardId: string, f: { id: string; mimeType: string; dataURL: string }) {
  await ownedBoard(userId, boardId);
  if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.mimeType)) throw new HttpError(400, "Можно добавлять только картинки");
  if (!f.dataURL.startsWith(`data:${f.mimeType};base64,`)) throw new HttpError(400, "Неверный файл");
  if (f.dataURL.length > MAX_FILE) throw new HttpError(413, "Картинка больше 2 МБ — уменьшите её");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(boardFiles).where(eq(boardFiles.boardId, boardId));
  if (n >= 200) throw new HttpError(413, "На доске уже 200 картинок");
  await db.insert(boardFiles).values({ boardId, fileId: f.id, mimeType: f.mimeType, dataUrl: f.dataURL }).onConflictDoNothing();
}

export async function trashBoard(userId: string, id: string) {
  await ownedBoard(userId, id);
  await db.update(boards).set({ deletedAt: new Date() }).where(eq(boards.id, id));
}

// ─── Папки ───

export async function createFolder(userId: string, input: { name: string; parentId?: string | null }) {
  const parentId = await assertFolder(userId, input.parentId);
  const name = cleanTitle(input.name) || "Новая папка";
  const id = newId();
  await db.insert(folders).values({ id, userId, parentId, name });
  return { id, name, parentId };
}

async function descendants(userId: string, folderId: string) {
  const all = await db.select({ id: folders.id, parentId: folders.parentId }).from(folders).where(eq(folders.userId, userId));
  const out = new Set([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of all) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; }
  }
  return [...out];
}

export async function updateFolder(userId: string, id: string, input: { name?: string; parentId?: string | null }) {
  await assertFolder(userId, id);
  const patch: Partial<typeof folders.$inferInsert> = {};
  if (input.name !== undefined) patch.name = cleanTitle(input.name) || "Папка";
  if (input.parentId !== undefined) {
    if (input.parentId) {
      await assertFolder(userId, input.parentId);
      if ((await descendants(userId, id)).includes(input.parentId)) throw new HttpError(400, "Нельзя переместить папку внутрь неё самой");
    }
    patch.parentId = input.parentId;
  }
  if (Object.keys(patch).length) await db.update(folders).set(patch).where(eq(folders.id, id));
}

/** Удалить папку: всё внутри уходит в корзину, вложенные папки удаляются. */
export async function deleteFolder(userId: string, id: string) {
  await assertFolder(userId, id);
  const ids = await descendants(userId, id);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(notes).set({ deletedAt: now, folderId: null }).where(and(eq(notes.userId, userId), inArray(notes.folderId, ids), isNull(notes.deletedAt)));
    await tx.update(boards).set({ deletedAt: now, folderId: null }).where(and(eq(boards.userId, userId), inArray(boards.folderId, ids), isNull(boards.deletedAt)));
    await tx.update(notes).set({ folderId: null }).where(and(eq(notes.userId, userId), inArray(notes.folderId, ids)));
    await tx.update(boards).set({ folderId: null }).where(and(eq(boards.userId, userId), inArray(boards.folderId, ids)));
    await tx.delete(folders).where(and(eq(folders.userId, userId), inArray(folders.id, ids)));
  });
}

// ─── Корзина ───

export async function getTrash(userId: string) {
  const [n, b] = await Promise.all([
    db.select({ id: notes.id, title: notes.title, deletedAt: notes.deletedAt }).from(notes)
      .where(and(eq(notes.userId, userId), isNotNull(notes.deletedAt))).orderBy(desc(notes.deletedAt)),
    db.select({ id: boards.id, title: boards.title, deletedAt: boards.deletedAt }).from(boards)
      .where(and(eq(boards.userId, userId), isNotNull(boards.deletedAt))).orderBy(desc(boards.deletedAt)),
  ]);
  return { notes: n, boards: b };
}

export async function restore(userId: string, kind: "note" | "board", id: string) {
  if (kind === "note") {
    const n = await ownedNote(userId, id, { deleted: true });
    const title = await uniqueTitle(userId, n.title, id);
    await db.update(notes).set({ deletedAt: null, title, folderId: null, updatedAt: new Date() }).where(eq(notes.id, id));
  } else {
    await ownedBoard(userId, id, { deleted: true });
    await db.update(boards).set({ deletedAt: null, folderId: null, updatedAt: new Date() }).where(eq(boards.id, id));
  }
}

export async function purge(userId: string, kind: "note" | "board" | "all", id?: string) {
  // История и ссылки удаляемых навсегда документов уходят вместе с ними.
  const gone = [
    ...(kind === "all" || kind === "note" ? await db.select({ id: notes.id }).from(notes).where(and(eq(notes.userId, userId), isNotNull(notes.deletedAt), id && kind === "note" ? eq(notes.id, id) : undefined)) : []),
    ...(kind === "all" || kind === "board" ? await db.select({ id: boards.id }).from(boards).where(and(eq(boards.userId, userId), isNotNull(boards.deletedAt), id && kind === "board" ? eq(boards.id, id) : undefined)) : []),
  ].map((x) => x.id);
  await forgetDocs(gone);
  if (kind === "all" || kind === "note") {
    await db.delete(notes).where(and(eq(notes.userId, userId), isNotNull(notes.deletedAt), id && kind === "note" ? eq(notes.id, id) : undefined));
  }
  if (kind === "all" || kind === "board") {
    await db.delete(boards).where(and(eq(boards.userId, userId), isNotNull(boards.deletedAt), id && kind === "board" ? eq(boards.id, id) : undefined));
  }
}

// ─── Поиск, теги, граф ───

function snippet(text: string, q: string) {
  const plain = stripCode(text).replace(/\s+/g, " ");
  const i = plain.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return plain.slice(0, 140);
  const start = Math.max(0, i - 60);
  return (start > 0 ? "…" : "") + plain.slice(start, i + q.length + 80).trim() + (i + q.length + 80 < plain.length ? "…" : "");
}

export async function search(userId: string, qRaw: string) {
  const q = qRaw.trim().slice(0, 200);
  if (!q) return { notes: [], boards: [] };
  if (q.startsWith("#") && q.length > 1) {
    const tag = q.slice(1).toLowerCase();
    const rows = await db.selectDistinct({ id: notes.id, title: notes.title, content: notes.content, updatedAt: notes.updatedAt }).from(noteTags)
      .innerJoin(notes, eq(notes.id, noteTags.noteId))
      .where(and(eq(notes.userId, userId), isNull(notes.deletedAt), sql`(${noteTags.tag} = ${tag} or ${noteTags.tag} like ${tag.replace(/[%_\\]/g, "\\$&") + "/%"})`))
      .orderBy(desc(notes.updatedAt)).limit(50);
    return { notes: rows.map((r) => ({ id: r.id, title: r.title, snippet: snippet(r.content, "#" + tag) })), boards: [] };
  }
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const [n, b] = await Promise.all([
    db.select({ id: notes.id, title: notes.title, content: notes.content, inTitle: sql<boolean>`${notes.title} ilike ${like}` }).from(notes)
      .where(and(eq(notes.userId, userId), isNull(notes.deletedAt), sql`(${notes.title} ilike ${like} or ${notes.content} ilike ${like})`))
      .orderBy(sql`${notes.title} ilike ${like} desc`, desc(notes.updatedAt)).limit(50),
    db.select({ id: boards.id, title: boards.title }).from(boards)
      .where(and(eq(boards.userId, userId), isNull(boards.deletedAt), sql`(${boards.title} ilike ${like} or ${boards.scene}::text ilike ${like})`))
      .orderBy(desc(boards.updatedAt)).limit(20),
  ]);
  return { notes: n.map((r) => ({ id: r.id, title: r.title, snippet: snippet(r.content, q) })), boards: b };
}

export async function getTags(userId: string) {
  return db.select({ tag: noteTags.tag, count: sql<number>`count(*)::int` }).from(noteTags)
    .innerJoin(notes, eq(notes.id, noteTags.noteId))
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt)))
    .groupBy(noteTags.tag).orderBy(sql`count(*) desc`, noteTags.tag).limit(500);
}

export async function getGraph(userId: string) {
  const [ns, links, bs, bn] = await Promise.all([
    db.select({ id: notes.id, title: notes.title }).from(notes).where(and(eq(notes.userId, userId), isNull(notes.deletedAt))),
    db.select({ from: noteLinks.noteId, target: noteLinks.target }).from(noteLinks)
      .innerJoin(notes, eq(notes.id, noteLinks.noteId)).where(and(eq(notes.userId, userId), isNull(notes.deletedAt))),
    db.select({ id: boards.id, title: boards.title }).from(boards).where(and(eq(boards.userId, userId), isNull(boards.deletedAt))),
    db.select({ boardId: boardNotes.boardId, noteId: boardNotes.noteId }).from(boardNotes)
      .innerJoin(boards, eq(boards.id, boardNotes.boardId)).where(and(eq(boards.userId, userId), isNull(boards.deletedAt))),
  ]);
  const byTitle = new Map(ns.map((n) => [normTitle(n.title), n.id]));
  const nodes: { id: string; title: string; kind: "note" | "ghost" | "board" }[] = ns.map((n) => ({ ...n, kind: "note" }));
  const edges: { source: string; target: string }[] = [];
  const ghosts = new Map<string, string>();
  for (const l of links) {
    let t = byTitle.get(l.target);
    if (!t) {
      t = ghosts.get(l.target);
      if (!t) { t = "ghost:" + l.target; ghosts.set(l.target, t); nodes.push({ id: t, title: l.target, kind: "ghost" }); }
    }
    if (t !== l.from) edges.push({ source: l.from, target: t });
  }
  const noteIds = new Set(ns.map((n) => n.id));
  const usedBoards = new Set(bn.filter((x) => noteIds.has(x.noteId)).map((x) => x.boardId));
  for (const b of bs) if (usedBoards.has(b.id)) nodes.push({ id: "board:" + b.id, title: b.title, kind: "board" });
  for (const x of bn) if (noteIds.has(x.noteId)) edges.push({ source: "board:" + x.boardId, target: x.noteId });
  return { nodes, edges };
}

// ─── Экспорт и импорт ───

export async function exportAll(userId: string) {
  const [f, n, b] = await Promise.all([
    db.select().from(folders).where(eq(folders.userId, userId)),
    db.select().from(notes).where(and(eq(notes.userId, userId), isNull(notes.deletedAt))),
    db.select().from(boards).where(and(eq(boards.userId, userId), isNull(boards.deletedAt))),
  ]);
  const files = b.length ? await db.select().from(boardFiles).where(inArray(boardFiles.boardId, b.map((x) => x.id))) : [];
  return { folders: f, notes: n, boards: b, files };
}

/** Импорт файлов: путь «Папка/Подпапка/Название.md» → папки + заметка; *.excalidraw → доска. */
export async function importFiles(userId: string, items: { path: string; content: string }[]) {
  const existing = await db.select({ id: folders.id, name: folders.name, parentId: folders.parentId }).from(folders).where(eq(folders.userId, userId));
  const cache = new Map(existing.map((f) => [`${f.parentId ?? ""}/${f.name.toLowerCase()}`, f.id]));
  async function folderFor(parts: string[]) {
    let parent: string | null = null;
    for (const raw of parts) {
      const name = cleanTitle(raw) || "Папка";
      const key = `${parent ?? ""}/${name.toLowerCase()}`;
      let fid = cache.get(key);
      if (!fid) {
        fid = newId();
        await db.insert(folders).values({ id: fid, userId, parentId: parent, name });
        cache.set(key, fid);
      }
      parent = fid;
    }
    return parent;
  }
  let notesCount = 0, boardsCount = 0, skipped = 0;
  for (const it of items) {
    const parts = it.path.split("/").filter((p) => p && p !== "." && p !== "..");
    const file = parts.pop() ?? "";
    if (parts[0]?.startsWith(".")) { skipped++; continue; } // .obsidian, .trash и т. п.
    const folderId = await folderFor(parts);
    if (/\.md$/i.test(file)) {
      await createNote(userId, { title: file.replace(/\.md$/i, ""), folderId, content: it.content });
      notesCount++;
    } else if (/\.excalidraw(\.json)?$/i.test(file)) {
      try {
        const data = JSON.parse(it.content) as { elements?: unknown[]; appState?: Record<string, unknown>; files?: Record<string, { id: string; mimeType: string; dataURL: string }> };
        if (!Array.isArray(data.elements)) { skipped++; continue; }
        const created = await createBoard(userId, {
          title: file.replace(/\.excalidraw(\.json)?$/i, ""), folderId,
          scene: { elements: data.elements, appState: { viewBackgroundColor: data.appState?.viewBackgroundColor } },
        });
        for (const fl of Object.values(data.files ?? {})) {
          try { await addBoardFile(userId, created.board.id, fl); } catch { /* пропускаем битые картинки */ }
        }
        boardsCount++;
      } catch { skipped++; }
    } else skipped++;
  }
  return { notes: notesCount, boards: boardsCount, skipped };
}

// ─── Возврат старой версии ───

export async function restoreVersion(userId: string, versionId: string) {
  const { getVersion } = await import("./history");
  const v = await getVersion(userId, versionId);
  if (v.kind === "note") {
    const cur = await ownedNote(userId, v.docId);
    await snapshot(userId, "note", cur.id, cur.title, { content: cur.content }, "restore");
    await updateNote(userId, cur.id, { content: v.data.content ?? "", version: cur.version });
  } else {
    const cur = await ownedBoard(userId, v.docId);
    if (!v.data.scene || (cur.scene.kind === "base") !== (v.data.scene.kind === "base")) throw new HttpError(409, "Эту версию нельзя вернуть");
    await snapshot(userId, "board", cur.id, cur.title, { scene: cur.scene }, "restore");
    await updateBoard(userId, cur.id, { scene: v.data.scene, force: true });
  }
  return { kind: v.kind, id: v.docId };
}
