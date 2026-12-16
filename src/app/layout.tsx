import type { Metadata, Viewport } from "next";
import { Golos_Text, Literata } from "next/font/google";
import "./globals.css";

const ui = Golos_Text({ subsets: ["latin", "cyrillic"], variable: "--font-ui", display: "swap" });
const text = Literata({ subsets: ["latin", "cyrillic"], variable: "--font-text", display: "swap" });

export const metadata: Metadata = {
  title: "Miro/Obsidian",
  description: "Заметки со связями и бесконечные доски в одном месте",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Miro/Obsidian", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F5F6F8" }, { media: "(prefers-color-scheme: dark)", color: "#15181F" }],
};

// Тема ставится до отрисовки, чтобы не мигало: выбор пользователя или системная.
const themeScript = `try{var t=localStorage.getItem("mo-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${ui.variable} ${text.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
