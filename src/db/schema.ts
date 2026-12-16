import { pgTable, text, timestamp, boolean, integer, jsonb, uniqueIndex, index, primaryKey } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ─── Вход (таблицы Better Auth) ───
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (t) => [index("session_user_idx").on(t.userId)]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [index("account_user_idx").on(t.userId)]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

// ─── Папки, заметки, доски ───
export const folders = pgTable("folders", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  parentId: text("parent_id"),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("folders_user_idx").on(t.userId)]);

export const notes = pgTable("notes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  folderId: text("folder_id"),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  pinned: boolean("pinned").notNull().default(false),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("notes_user_idx").on(t.userId),
  // Ссылка [[Название]] должна вести в одну заметку: название уникально (без учёта регистра) среди живых.
  uniqueIndex("notes_user_title_uq").on(t.userId, sql`lower(${t.title})`).where(sql`${t.deletedAt} is null`),
]);

/** Исходящие ссылки [[...]] заметки — по названию цели в нижнем регистре (цель может ещё не существовать). */
export const noteLinks = pgTable("note_links", {
  noteId: text("note_id").notNull().references(() => notes.id, { onDelete: "cascade" }),
  target: text("target").notNull(),
}, (t) => [primaryKey({ columns: [t.noteId, t.target] }), index("note_links_target_idx").on(t.target)]);

export const noteTags = pgTable("note_tags", {
  noteId: text("note_id").notNull().references(() => notes.id, { onDelete: "cascade" }),
  tag: text("tag").notNull(),
}, (t) => [primaryKey({ columns: [t.noteId, t.tag] }), index("note_tags_tag_idx").on(t.tag)]);

export type BoardScene = {
  elements: unknown[];
  appState?: Record<string, unknown>;
  /** Заготовка (шаблон, приветственная доска): браузер превращает её в элементы при первом открытии. */
  skeleton?: unknown[];
  /** Таблица-база (lib/base.ts) вместо холста. */
  kind?: "base";
  base?: import("@/lib/base").BaseData;
};

export const boards = pgTable("boards", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  folderId: text("folder_id"),
  title: text("title").notNull(),
  scene: jsonb("scene").$type<BoardScene>().notNull().default({ elements: [] }),
  pinned: boolean("pinned").notNull().default(false),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [index("boards_user_idx").on(t.userId)]);

/** Картинки на доске (dataURL, сжатые в браузере). */
export const boardFiles = pgTable("board_files", {
  boardId: text("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  fileId: text("file_id").notNull(),
  mimeType: text("mime_type").notNull(),
  dataUrl: text("data_url").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.boardId, t.fileId] })]);

/** Какие заметки лежат карточками на доске — для «Ссылаются сюда». */
export const boardNotes = pgTable("board_notes", {
  boardId: text("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  noteId: text("note_id").notNull(),
}, (t) => [primaryKey({ columns: [t.boardId, t.noteId] }), index("board_notes_note_idx").on(t.noteId)]);

/**
 * История версий: снимок заметки или доски/базы до правки.
 * Новый снимок — не чаще раза в 10 минут на документ (см. store.snapshot), хранится ограниченное число.
 */
export const versions = pgTable("versions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"note" | "board">().notNull(),
  docId: text("doc_id").notNull(),
  title: text("title").notNull(),
  data: jsonb("data").$type<{ content?: string; scene?: BoardScene }>().notNull(),
  /** edit — до правки, restore — перед возвратом старой версии. */
  reason: text("reason").$type<"edit" | "restore">().notNull().default("edit"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("versions_doc_idx").on(t.docId, t.createdAt)]);

/** Ссылка «только просмотр»: кто угодно со ссылкой видит документ без входа. Отключить = удалить строку. */
export const shares = pgTable("shares", {
  token: text("token").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"note" | "board">().notNull(),
  docId: text("doc_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("shares_doc_uq").on(t.kind, t.docId)]);
