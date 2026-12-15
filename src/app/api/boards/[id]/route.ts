import { z } from "zod";
import { body, id, route } from "@/server/api";
import { getBoard, trashBoard, updateBoard } from "@/server/store";
type P = { id: string };
const S = z.object({
  title: z.string().max(300).optional(), folderId: id.nullable().optional(), pinned: z.boolean().optional(),
  version: z.number().int().optional(), force: z.boolean().optional(),
  scene: z.object({ elements: z.array(z.any()).max(20000), appState: z.record(z.string(), z.any()).optional() }).optional(),
});
export const GET = route<P>(({ userId, params }) => getBoard(userId, id.parse(params.id)));
export const PATCH = route<P>(async ({ userId, params, req }) => updateBoard(userId, id.parse(params.id), await body(req, S)));
export const DELETE = route<P>(async ({ userId, params }) => { await trashBoard(userId, id.parse(params.id)); });
