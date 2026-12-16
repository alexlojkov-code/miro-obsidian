"use client";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { BoardScene } from "@/db/schema";
import { noteIdFromUrl, NOTE_URL_PREFIX } from "@/lib/note-url";

/** Доска по ссылке: только смотреть и двигать вид. Карточки заметок — название и начало текста. */
export default function SharedCanvas({ scene, files, cards }: {
  scene: BoardScene; files: { id: string; mimeType: string; dataURL: string }[]; cards: Record<string, { title: string; excerpt: string }>;
}) {
  const bg = scene.appState?.viewBackgroundColor as string | undefined;
  return (
    <Excalidraw
      viewModeEnabled
      initialData={{
        elements: scene.elements as never,
        appState: { viewBackgroundColor: !bg || bg === "#15181F" ? "#F5F6F8" : bg } as never,
        files: Object.fromEntries(files.map((f) => [f.id, { ...f, created: 0 }])) as never,
        scrollToContent: true,
      }}
      langCode="ru-RU"
      UIOptions={{ canvasActions: { export: false, saveAsImage: false, loadScene: false, saveToActiveFile: false, toggleTheme: false, clearCanvas: false, changeViewBackgroundColor: false } }}
      validateEmbeddable={(link) => (link.startsWith(NOTE_URL_PREFIX) ? true : undefined)}
      renderEmbeddable={(el) => {
        const id = noteIdFromUrl(el.link);
        if (!id) return null;
        const c = cards[id];
        return c
          ? <div className="note-card"><b>{c.title}</b><p>{c.excerpt || "Пустая заметка"}</p></div>
          : <div className="note-card missing"><b>Заметка недоступна</b></div>;
      }}
    />
  );
}
