import type { MetadataRoute } from "next";

/** Чтобы сайт ставился как приложение: на компьютер (Chrome → «Установить») и на телефон («На экран Домой»). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Miro/Obsidian",
    short_name: "Miro/Obsidian",
    description: "Заметки со связями и бесконечные доски в одном месте",
    lang: "ru",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#F5F6F8",
    theme_color: "#F5F6F8",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
