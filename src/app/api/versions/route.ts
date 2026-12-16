import { z } from "zod";
import { id, route } from "@/server/api";
import { listVersions } from "@/server/history";
const Q = z.object({ kind: z.enum(["note", "board"]), id });
export const GET = route(async ({ userId, req }) => {
  const p = Q.parse(Object.fromEntries(new URL(req.url).searchParams));
  return { versions: await listVersions(userId, p.kind, p.id) };
});
