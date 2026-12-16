import { z } from "zod";
import { body, id, route } from "@/server/api";
import { createBoard } from "@/server/store";
import { sceneSchema } from "@/server/base-schema";
const S = z.object({
  title: z.string().max(300).optional(), folderId: id.nullable().optional(),
  scene: sceneSchema(true).optional(),
});
export const POST = route(async ({ userId, req }) => createBoard(userId, await body(req, S)));
