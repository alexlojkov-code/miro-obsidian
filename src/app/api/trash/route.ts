import { z } from "zod";
import { body, id, route } from "@/server/api";
import { getTrash, purge, restore } from "@/server/store";
const S = z.discriminatedUnion("action", [
  z.object({ action: z.literal("restore"), kind: z.enum(["note", "board"]), id }),
  z.object({ action: z.literal("purge"), kind: z.enum(["note", "board"]), id }),
  z.object({ action: z.literal("empty") }),
]);
export const GET = route(({ userId }) => getTrash(userId));
export const POST = route(async ({ userId, req }) => {
  const b = await body(req, S);
  if (b.action === "restore") await restore(userId, b.kind, b.id);
  else if (b.action === "purge") await purge(userId, b.kind, b.id);
  else await purge(userId, "all");
});
