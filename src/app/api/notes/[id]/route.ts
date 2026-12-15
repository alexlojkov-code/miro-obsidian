import { z } from "zod";
import { body, id, route } from "@/server/api";
import { getNote, trashNote, updateNote } from "@/server/store";
type P = { id: string };
const S = z.object({
  title: z.string().max(300).optional(), content: z.string().max(2_000_000).optional(),
  folderId: id.nullable().optional(), pinned: z.boolean().optional(), version: z.number().int().optional(),
});
export const GET = route<P>(({ userId, params }) => getNote(userId, id.parse(params.id)));
export const PATCH = route<P>(async ({ userId, params, req }) => updateNote(userId, id.parse(params.id), await body(req, S)));
export const DELETE = route<P>(async ({ userId, params }) => { await trashNote(userId, id.parse(params.id)); });
