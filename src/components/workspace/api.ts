"use client";

export type FolderT = { id: string; name: string; parentId: string | null };
export type ItemT = { id: string; title: string; folderId: string | null; pinned: boolean; updatedAt: string; isBase?: boolean };
export type Tree = { folders: FolderT[]; notes: ItemT[]; boards: ItemT[] };
export type NoteT = { id: string; title: string; content: string; folderId: string | null; pinned: boolean; version: number; updatedAt: string };
export type Backlinks = { notes: { id: string; title: string; context: string }[]; boards: { id: string; title: string }[] };

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: unknown) { super(message); }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      keepalive: opts.keepalive,
      cache: "no-store",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "Нет связи с сервером. Изменения сохранятся, когда связь вернётся.");
  }
  if (res.status === 401) { location.href = "/login"; throw new ApiError(401, "Войдите заново"); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? "Ошибка сервера", json.data);
  return json as T;
}
