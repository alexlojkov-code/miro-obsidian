import { z } from "zod";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { body, id, route } from "@/server/api";
import { db, schema } from "@/db";
import { plainExcerpt } from "@/lib/md";
const S = z.object({ ids: z.array(id).max(500) });
/** Короткое содержимое заметок для карточек на доске. */
export const POST = route(async ({ userId, req }) => {
  const { ids } = await body(req, S);
  if (!ids.length) return { cards: [] };
  const n = schema.notes;
  const rows = await db.select({ id: n.id, title: n.title, content: n.content }).from(n)
    .where(and(eq(n.userId, userId), isNull(n.deletedAt), inArray(n.id, ids)));
  return { cards: rows.map((r) => ({ id: r.id, title: r.title, excerpt: plainExcerpt(r.content, 400) })) };
});
