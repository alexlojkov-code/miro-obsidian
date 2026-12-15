import { z } from "zod";
import { body, id, route } from "@/server/api";
import { resolveNote } from "@/server/store";
const S = z.object({ title: z.string().min(1).max(300), folderId: id.nullable().optional() });
export const POST = route(async ({ userId, req }) => {
  const b = await body(req, S);
  return resolveNote(userId, b.title, b.folderId);
});
