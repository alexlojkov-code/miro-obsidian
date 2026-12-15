import { describe, it, expect } from "vitest";
import { parseLinks, linkTargets, parseTags, renameLinks, dailyTitle, cleanTitle, plainExcerpt } from "./md";

describe("ссылки", () => {
  it("находит обычные, с разделом, с подписью и встраивания", () => {
    const l = parseLinks("См. [[Shop — этапы]], [[VELA#Фото|фото]] и ![[Схема]]");
    expect(l).toEqual([
      { target: "Shop — этапы", heading: undefined, alias: undefined, embed: false },
      { target: "VELA", heading: "Фото", alias: "фото", embed: false },
      { target: "Схема", heading: undefined, alias: undefined, embed: true },
    ]);
  });
  it("игнорирует код", () => {
    expect(linkTargets("`[[a]]`\n```\n[[b]]\n```\n[[C]] [[c]]")).toEqual(["c"]);
  });
});

describe("теги", () => {
  it("теги, но не заголовки и не числа", () => {
    expect(parseTags("# Заголовок\n#магазин и #декабрь/2026, задача #1 (#идея)")).toEqual(["магазин", "декабрь/2026", "идея"]);
  });
  it("не берёт якоря из ссылок", () => {
    expect(parseTags("[[VELA#Фото]] текст")).toEqual([]);
  });
});

describe("переименование", () => {
  it("меняет все виды ссылок, кроме кода", () => {
    const src = "[[Старое]] [[старое#Раздел]] [[Старое|тут]] ![[Старое]] `[[Старое]]` [[Старое имя]]";
    expect(renameLinks(src, "Старое", "Новое")).toBe("[[Новое]] [[Новое#Раздел]] [[Новое|тут]] ![[Новое]] `[[Старое]]` [[Старое имя]]");
  });
});

describe("прочее", () => {
  it("название ежедневной заметки", () => {
    expect(dailyTitle(new Date(2026, 11, 15))).toBe("15 декабря 2026");
  });
  it("чистит название", () => {
    expect(cleanTitle("  Shop: этапы [1] / план ")).toBe("Shop этапы 1 план");
  });
  it("выдержка без разметки", () => {
    expect(plainExcerpt("# Заголовок\n- [x] Готово **жирно** и [[Ссылка|подпись]]")).toBe("Заголовок Готово жирно и подпись");
  });
});
