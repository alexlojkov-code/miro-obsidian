import { z } from "zod";
import { body, id, route } from "@/server/api";
import { addBoardFile } from "@/server/store";
type P = { id: string };
const S = z.object({ id: z.string().regex(/^[\w-]{4,128}$/), mimeType: z.string().max(40), dataURL: z.string() });
export const POST = route<P>(async ({ userId, params, req }) => { await addBoardFile(userId, id.parse(params.id), await body(req, S)); });
