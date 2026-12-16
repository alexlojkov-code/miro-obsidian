"use client";
import dynamic from "next/dynamic";
import type { BoardScene } from "@/db/schema";
import type { BaseData } from "@/lib/base";
import { BaseTable } from "@/components/workspace/History";

type Cards = Record<string, { title: string; excerpt: string }>;

const Canvas = dynamic(() => import("./SharedCanvas"), { ssr: false, loading: () => <p className="sh-empty">Открываю доску…</p> });

export function SharedBoard(p: { scene: BoardScene; files: { id: string; mimeType: string; dataURL: string }[]; cards: Cards }) {
  return <Canvas {...p} />;
}

export function SharedBase({ base, cards }: { base: BaseData; cards: Cards }) {
  return (
    <>
      <BaseTable base={base} noteTitle={(id) => cards[id]?.title ?? "заметка"} />
      <p className="sh-count">{base.rows.length} {plural(base.rows.length)}</p>
    </>
  );
}
function plural(n: number) {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? "запись" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "записи" : "записей";
}
