import { route } from "@/server/api";
import { search } from "@/server/store";
export const GET = route(({ userId, req }) => search(userId, new URL(req.url).searchParams.get("q") ?? ""));
