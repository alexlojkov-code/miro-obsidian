import { describe, expect, it } from "vitest";
import { baseFromNotes, baseFromTemplate, baseNoteIds, baseToCsv, cellText, type Field } from "./base";

describe("таблица-база", () => {
  it("шаблон задач открывается канбаном по статусу", () => {
    const b = baseFromTemplate("tasks");
    expect(b.view).toBe("kanban");
    expect(b.fields.find((f) => f.id === "status")?.options).toHaveLength(3);
    expect(b.rows[0].cells.status).toBe(b.fields.find((f) => f.id === "status")!.options![0].id);
  });

  it("база из заметок ссылается на каждую заметку", () => {
    const b = baseFromNotes([{ id: "n1", title: "UP" }, { id: "n2", title: "MUZY" }]);
    expect(b.rows.map((r) => r.cells.title)).toEqual(["UP", "MUZY"]);
    expect(baseNoteIds(b).sort()).toEqual(["n1", "n2"]);
  });

  it("текст ячеек: метки, флажок, заметка", () => {
    const sel: Field = { id: "s", name: "С", type: "multi", options: [{ id: "a", name: "Сок", color: "#E4E7EC" }, { id: "b", name: "Нектар", color: "#E4E7EC" }] };
    expect(cellText(sel, ["a", "b"])).toBe("Сок, Нектар");
    expect(cellText({ id: "c", name: "Ф", type: "check" }, true)).toBe("да");
    expect(cellText({ id: "n", name: "З", type: "note" }, "n1", () => "UP")).toBe("UP");
  });

  it("CSV: точка с запятой, кавычки и BOM для Excel", () => {
    const b = baseFromTemplate("empty");
    b.rows = [{ id: "r", cells: { title: 'Сок; "яблоко"' } }];
    const csv = baseToCsv(b);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"Сок; ""яблоко"""');
  });
});
