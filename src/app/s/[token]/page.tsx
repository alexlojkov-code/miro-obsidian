import type { Metadata } from "next";
import Link from "next/link";
import { dbReady } from "@/db";
import { readShared } from "@/server/history";
import { renderNote } from "@/lib/render";
import { SharedBoard, SharedBase } from "@/components/shared/Shared";

type P = { params: Promise<{ token: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: P): Promise<Metadata> {
  await dbReady();
  const d = await readShared((await params).token);
  return { title: d ? `${d.title} — Miro/Obsidian` : "Ссылка не работает — Miro/Obsidian", referrer: "no-referrer", robots: { index: false, follow: false } };
}

const fmt = (d: Date) => d.toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tashkent" });

export default async function SharedPage({ params }: P) {
  await dbReady();
  const d = await readShared((await params).token);
  if (!d) {
    return (
      <main className="sh-gone">
        <h1>Ссылка не работает</h1>
        <p>Владелец отключил её или удалил документ. Попросите у него новую ссылку.</p>
        <Link className="btn" href="/">На главную</Link>
      </main>
    );
  }
  const isBase = d.kind === "board" && d.scene.kind === "base";
  return (
    <div className={"sh" + (d.kind === "board" && !isBase ? " sh-canvas" : "")}>
      <header className="sh-bar">
        <Link href="/" className="sh-brand" aria-label="Miro/Obsidian — главная">M/O</Link>
        <h1 className="sh-title">{d.title}</h1>
        <span className="sh-ro">Только просмотр</span>
        <span className="sh-time">Изменено {fmt(d.updatedAt)}</span>
      </header>
      {d.kind === "note" ? (
        <main className="sh-note">
          <article className="reading" dangerouslySetInnerHTML={{
            // Ссылки [[…]] и теги ведут внутрь чужого аккаунта — гостю показываем их просто текстом, задачи не нажимаются.
            __html: renderNote(d.content, () => true)
              .replace(/<a href="#" class="(wikilink|tag)[^"]*"[^>]*>(.*?)<\/a>/g, '<span class="sh-link">$2</span>')
              .replace(/<input type="checkbox"/g, '<input type="checkbox" disabled'),
          }} />
          {!d.content.trim() && <p className="sh-empty">Заметка пустая</p>}
        </main>
      ) : isBase ? (
        <main className="sh-base"><SharedBase base={d.scene.base!} cards={d.cards} /></main>
      ) : (
        <main className="sh-board"><SharedBoard scene={d.scene} files={d.files} cards={d.cards} /></main>
      )}
    </div>
  );
}
