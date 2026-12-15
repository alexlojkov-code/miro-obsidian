import { z } from "zod";
import { body, route } from "@/server/api";
import { importFiles } from "@/server/store";
const S = z.object({ files: z.array(z.object({ path: z.string().max(1000), content: z.string() })).max(500) });
export const POST = route(async ({ userId, req }) => importFiles(userId, (await body(req, S)).files));
