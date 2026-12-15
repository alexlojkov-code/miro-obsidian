import "server-only";
import { z } from "zod";
import { getUser } from "@/lib/session";

export class HttpError extends Error {
  constructor(public status: number, message: string, public data?: unknown) { super(message); }
}

type Ctx<P> = { userId: string; req: Request; params: P };

/** Обёртка маршрута: вход обязателен, ошибки — понятным JSON без внутренностей. */
export function route<P = Record<string, string>>(fn: (ctx: Ctx<P>) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      const user = await getUser();
      if (!user) return Response.json({ error: "Войдите, чтобы продолжить" }, { status: 401 });
      const out = await fn({ userId: user.id, req, params: await ctx.params });
      if (out instanceof Response) return out;
      return Response.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message, data: e.data }, { status: e.status });
      if (e instanceof z.ZodError) return Response.json({ error: "Неверные данные запроса" }, { status: 400 });
      console.error(e);
      return Response.json({ error: "Сервер не смог выполнить действие. Попробуйте ещё раз." }, { status: 500 });
    }
  };
}

export async function body<T extends z.ZodType>(req: Request, schema: T, maxBytes = 4_000_000): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "Слишком большой объём данных");
  let json: unknown;
  try { json = JSON.parse(text || "{}"); } catch { throw new HttpError(400, "Неверный JSON"); }
  return schema.parse(json);
}

export const id = z.string().regex(/^[\w-]{6,64}$/);
export const newId = () => crypto.randomUUID();
