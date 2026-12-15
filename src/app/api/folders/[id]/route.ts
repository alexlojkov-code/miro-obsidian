import { z } from "zod";
import { body, id, route } from "@/server/api";
import { deleteFolder, updateFolder } from "@/server/store";
type P = { id: string };
const S = z.object({ name: z.string().max(200).optional(), parentId: id.nullable().optional() });
export const PATCH = route<P>(async ({ userId, params, req }) => { await updateFolder(userId, id.parse(params.id), await body(req, S)); });
export const DELETE = route<P>(async ({ userId, params }) => { await deleteFolder(userId, id.parse(params.id)); });
