import { route } from "@/server/api";
import { getTree } from "@/server/store";
export const GET = route(({ userId }) => getTree(userId));
