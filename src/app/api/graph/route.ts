import { route } from "@/server/api";
import { getGraph } from "@/server/store";
export const GET = route(({ userId }) => getGraph(userId));
