import { route } from "@/server/api";
import { getTags } from "@/server/store";
export const GET = route(async ({ userId }) => ({ tags: await getTags(userId) }));
