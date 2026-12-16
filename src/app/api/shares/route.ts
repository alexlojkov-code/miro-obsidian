import { z } from "zod";
import { body, id, route } from "@/server/api";
import { createShare, deleteShare, getShare } from "@/server/history";
const S = z.object({ kind: z.enum(["note", "board"]), id });
export const GET = route(async ({ userId, req }) => {
  const p = S.parse(Object.fromEntries(new URL(req.url).searchParams));
  return getShare(userId, p.kind, p.id);
});
export const POST = route(async ({ userId, req }) => { const p = await body(req, S); return createShare(userId, p.kind, p.id); });
export const DELETE = route(async ({ userId, req }) => { const p = await body(req, S); await deleteShare(userId, p.kind, p.id); });
