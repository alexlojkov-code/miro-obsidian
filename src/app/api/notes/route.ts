import { z } from "zod";
import { body, id, route } from "@/server/api";
import { createNote } from "@/server/store";
const S = z.object({ title: z.string().max(300).optional(), folderId: id.nullable().optional(), content: z.string().max(2_000_000).optional() });
export const POST = route(async ({ userId, req }) => createNote(userId, await body(req, S)));
