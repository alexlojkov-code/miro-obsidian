import { id, route } from "@/server/api";
import { getVersion } from "@/server/history";
import { restoreVersion } from "@/server/store";
type P = { id: string };
export const GET = route<P>(async ({ userId, params }) => ({ version: await getVersion(userId, id.parse(params.id)) }));
/** Вернуть эту версию (текущее состояние сначала сохраняется в историю). */
export const POST = route<P>(async ({ userId, params }) => restoreVersion(userId, id.parse(params.id)));
