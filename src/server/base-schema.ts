import "server-only";
import { z } from "zod";
import { LIMITS } from "@/lib/base";

/** Проверка таблицы-базы с сервера: только известные поля и разумные размеры. */
const key = z.string().regex(/^[\w-]{1,64}$/);
const option = z.object({ id: key, name: z.string().max(120), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/) });
const field = z.object({
  id: key, name: z.string().max(120),
  type: z.enum(["text", "number", "select", "multi", "date", "check", "url", "note"]),
  options: z.array(option).max(LIMITS.options).optional(),
});
const cell = z.union([z.string().max(LIMITS.text), z.number().finite(), z.boolean(), z.array(key).max(LIMITS.options), z.null()]);
const row = z.object({ id: key, cells: z.record(key, cell), createdAt: z.number().optional() });
const view = z.object({
  type: z.enum(["table", "cards", "kanban"]), groupBy: key.nullable().optional(),
  sort: z.object({ field: key, dir: z.enum(["asc", "desc"]) }).nullable().optional(),
});
export const baseSchema = z.object({
  fields: z.array(field).min(1).max(LIMITS.fields),
  rows: z.array(row).max(LIMITS.rows),
  view: z.enum(["table", "cards", "kanban"]),
  views: z.object({ table: view.optional(), cards: view.optional(), kanban: view.optional() }),
});

/** Сцена доски или базы. */
export const sceneSchema = (withSkeleton: boolean) => z.object({
  elements: z.array(z.any()).max(20000),
  appState: z.record(z.string(), z.any()).optional(),
  skeleton: withSkeleton ? z.array(z.any()).max(2000).optional() : z.undefined().optional(),
  kind: z.literal("base").optional(),
  base: baseSchema.optional(),
}).refine((s) => (s.kind === "base") === Boolean(s.base), { message: "base" });
