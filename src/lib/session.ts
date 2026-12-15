import "server-only";
import { headers } from "next/headers";
import { auth } from "./auth";
import { dbReady } from "@/db";

/** Текущий пользователь из сессии или null. Владелец данных берётся только отсюда — никогда из запроса. */
export async function getUser() {
  await dbReady();
  const s = await auth.api.getSession({ headers: await headers() });
  return s?.user ?? null;
}
