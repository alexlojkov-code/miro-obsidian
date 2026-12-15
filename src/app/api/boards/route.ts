import { z } from "zod";
import { body, id, route } from "@/server/api";
import { createBoard } from "@/server/store";
const S = z.object({
  title: z.string().max(300).optional(), folderId: id.nullable().optional(),
  scene: z.object({ elements: z.array(z.any()).max(20000), appState: z.record(z.string(), z.any()).optional(), skeleton: z.array(z.any()).max(2000).optional() }).optional(),
});
export const POST = route(async ({ userId, req }) => createBoard(userId, await body(req, S)));
