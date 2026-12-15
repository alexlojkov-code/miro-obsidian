import { z } from "zod";
import { body, id, route } from "@/server/api";
import { createFolder } from "@/server/store";
const S = z.object({ name: z.string().max(200), parentId: id.nullable().optional() });
export const POST = route(async ({ userId, req }) => createFolder(userId, await body(req, S)));
