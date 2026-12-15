import { convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/**
 * Раздел = фрейм Excalidraw: область с названием, содержимое двигается вместе с ней.
 * Цвет раздела хранится в customData.color фрейма, а рисуется отдельной заблокированной
 * подложкой внутри фрейма (customData.sectionBg = id фрейма) — сам фрейм заливку не рисует.
 */
export type El = ExcalidrawElement;
export type Section = El & { type: "frame"; name: string | null };

export const SECTION_COLORS: { name: string; bg: string | null }[] = [
  { name: "Без цвета", bg: null },
  { name: "Жёлтый", bg: "#FFF5D1" },
  { name: "Зелёный", bg: "#E1F3E6" },
  { name: "Розовый", bg: "#FDE6DF" },
  { name: "Голубой", bg: "#E3EAFF" },
  { name: "Сиреневый", bg: "#F0E6FA" },
  { name: "Серый", bg: "#ECEEF2" },
];

type CD = { color?: string | null; order?: number; sectionBg?: string; sticky?: boolean } | undefined;
export const cd = (e: El) => (e.customData ?? undefined) as CD;
export const isSection = (e: El): e is Section => e.type === "frame" && !e.isDeleted;
export const isSectionBg = (e: El) => typeof cd(e)?.sectionBg === "string";
export const isSticky = (e: El) => e.type === "rectangle" && cd(e)?.sticky === true;

export function listSections(els: readonly El[]): Section[] {
  const frames = els.filter(isSection);
  const pos = new Map(frames.map((f, i) => [f.id, i]));
  return frames.sort((a, b) => (cd(a)?.order ?? 1e9 + pos.get(a.id)!) - (cd(b)?.order ?? 1e9 + pos.get(b.id)!));
}

export const sectionName = (s: Section, i: number) => (s.name?.trim() ? s.name : `Раздел ${i + 1}`);

/** Новый пустой раздел. */
export function makeSection(x: number, y: number, width: number, height: number, name: string, order: number): Section {
  const [rect] = convertToExcalidrawElements([{ type: "rectangle", x, y, width, height } as never]) as El[];
  return {
    ...rect, type: "frame", name, roundness: null, backgroundColor: "transparent", strokeColor: "#bbb",
    fillStyle: "solid", strokeWidth: 2, roughness: 0, customData: { order },
  } as unknown as Section;
}

/**
 * Подложки разделов догоняют свои фреймы: размер, место, цвет, удаление.
 * Безымянные фреймы (нарисованные инструментом) получают название «Раздел N».
 * Возвращает новый список элементов или null, если всё уже в порядке.
 */
export function syncSections(all: readonly El[], creatingId: string | null): El[] | null {
  const frames = new Map(all.filter(isSection).map((f) => [f.id, f]));
  let changed = false;
  const haveBg = new Set<string>();
  let n = frames.size;
  let out: El[] = all.map((e) => {
    if (isSection(e) && !e.name?.trim() && e.id !== creatingId) {
      changed = true;
      return newElementWith(e, { name: `Раздел ${n++}`, customData: { ...cd(e), order: cd(e)?.order ?? Date.now() } } as never);
    }
    const fid = cd(e)?.sectionBg;
    if (!fid) return e;
    const f = frames.get(fid);
    const color = f ? cd(f)?.color : null;
    if (!f || !color || haveBg.has(fid)) {
      if (e.isDeleted) return e;
      changed = true;
      return newElementWith(e, { isDeleted: true });
    }
    haveBg.add(fid);
    if (e.isDeleted || e.x !== f.x || e.y !== f.y || e.width !== f.width || e.height !== f.height || e.backgroundColor !== color || e.frameId !== f.id || !e.locked || e.angle !== 0) {
      changed = true;
      return newElementWith(e, { isDeleted: false, x: f.x, y: f.y, width: f.width, height: f.height, backgroundColor: color, frameId: f.id, locked: true, angle: 0 } as never);
    }
    return e;
  });
  // Цвет задан, а подложки нет — создаём и кладём под всё содержимое раздела.
  for (const f of frames.values()) {
    const color = cd(f)?.color;
    if (!color || haveBg.has(f.id) || f.id === creatingId) continue;
    const [rect] = convertToExcalidrawElements([{
      type: "rectangle", x: f.x, y: f.y, width: f.width, height: f.height,
      backgroundColor: color, fillStyle: "solid", strokeColor: "transparent", strokeWidth: 1, roughness: 0, roundness: null,
    } as never]) as El[];
    const bg = { ...rect, locked: true, frameId: f.id, customData: { sectionBg: f.id }, index: null } as unknown as El;
    const first = out.findIndex((e) => e.id === f.id || e.frameId === f.id);
    out = [...out.slice(0, Math.max(first, 0)), bg, ...out.slice(Math.max(first, 0))];
    changed = true;
  }
  return changed ? out : null;
}
