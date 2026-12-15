/**
 * Шаблоны досок — «заготовки» элементов Excalidraw (ExcalidrawElementSkeleton).
 * Браузер превращает их в настоящие элементы через convertToExcalidrawElements при первом открытии доски.
 */
export const STICKY_COLORS = [
  { name: "Жёлтый", bg: "#FFE58A" },
  { name: "Зелёный", bg: "#BDE7C9" },
  { name: "Розовый", bg: "#FFC9B8" },
  { name: "Голубой", bg: "#C9D7FF" },
  { name: "Сиреневый", bg: "#E2D1F5" },
  { name: "Серый", bg: "#E4E7EC" },
] as const;

type Sk = Record<string, unknown>;

export function sticky(x: number, y: number, text: string, bg: string = STICKY_COLORS[0].bg, id?: string, size = 180): Sk {
  return {
    type: "rectangle", id, x, y, width: size, height: size,
    backgroundColor: bg, fillStyle: "solid", strokeColor: "transparent", strokeWidth: 1, roughness: 0, roundness: null,
    customData: { sticky: true },
    label: { text, fontSize: 20, fontFamily: 2, textAlign: "left", verticalAlign: "top", strokeColor: "#1D222B" },
  };
}

function text(x: number, y: number, t: string, fontSize = 28): Sk {
  return { type: "text", x, y, text: t, fontSize, fontFamily: 2, strokeColor: "#1D222B" };
}

function frame(id: string, name: string, children: string[]): Sk {
  return { type: "frame", id, name, children };
}

function box(x: number, y: number, w: number, h: number, id: string, label?: string, bg = "transparent", middle = false): Sk {
  return {
    type: "rectangle", id, x, y, width: w, height: h, backgroundColor: bg, fillStyle: "solid", strokeColor: "#9AA3B5",
    strokeWidth: 1, roughness: 0, roundness: { type: 3 },
    ...(label ? { label: { text: label, fontSize: 20, fontFamily: 2, verticalAlign: middle ? "middle" : "top", strokeColor: "#1D222B" } } : {}),
  };
}

/** Стрелка-связь: координаты начала и конца нужны для первой отрисовки, дальше Excalidraw держит привязку сам. */
function arrow(from: string, to: string, x1: number, y1: number, x2: number, y2: number): Sk {
  return {
    type: "arrow", x: x1, y: y1, width: x2 - x1, height: y2 - y1, points: [[0, 0], [x2 - x1, y2 - y1]],
    strokeColor: "#2E4BE0", strokeWidth: 2, roughness: 0, start: { id: from }, end: { id: to },
  };
}

function columns(names: string[], colW = 300, h = 620): Sk[] {
  const out: Sk[] = [];
  names.forEach((n, i) => {
    out.push(box(i * (colW + 30), 0, colW, h, `col${i}`, undefined, "#EEF1F6"));
    out.push(text(i * (colW + 30) + 20, 18, n, 24));
  });
  return out;
}

export type TemplateId = "blank" | "kanban" | "retro" | "mindmap" | "swot" | "week" | "journey";

export const TEMPLATES: { id: TemplateId; name: string; hint: string; build: () => Sk[] }[] = [
  { id: "blank", name: "Пустая доска", hint: "Чистое поле", build: () => [] },
  {
    id: "kanban", name: "Канбан", hint: "Задачи по колонкам",
    build: () => [
      ...columns(["Сделать", "В работе", "Готово"]),
      sticky(30, 70, "Первая задача", STICKY_COLORS[0].bg), sticky(30, 270, "Вторая задача", STICKY_COLORS[0].bg),
      sticky(360, 70, "Задача в работе", STICKY_COLORS[3].bg), sticky(690, 70, "Готовая задача", STICKY_COLORS[1].bg),
    ],
  },
  {
    id: "retro", name: "Ретроспектива", hint: "Что было хорошо, что улучшить",
    build: () => [
      ...columns(["Было хорошо", "Можно лучше", "Что сделаем"]),
      sticky(30, 70, "", STICKY_COLORS[1].bg), sticky(360, 70, "", STICKY_COLORS[2].bg), sticky(690, 70, "", STICKY_COLORS[3].bg),
    ],
  },
  {
    id: "mindmap", name: "Карта мыслей", hint: "Идея в центре, ветки вокруг",
    build: () => [
      box(400, 260, 220, 90, "c", "Главная идея", "#DFE5FB", true),
      box(60, 60, 200, 70, "a1", "Ветка 1", "transparent", true), box(760, 60, 200, 70, "a2", "Ветка 2", "transparent", true),
      box(60, 480, 200, 70, "a3", "Ветка 3", "transparent", true), box(760, 480, 200, 70, "a4", "Ветка 4", "transparent", true),
      arrow("c", "a1", 400, 290, 260, 110), arrow("c", "a2", 620, 290, 760, 110),
      arrow("c", "a3", 400, 330, 260, 500), arrow("c", "a4", 620, 330, 760, 500),
    ],
  },
  {
    id: "swot", name: "SWOT", hint: "Сильные и слабые стороны",
    build: () => [
      box(0, 0, 420, 320, "s", "Сильные стороны", "#E3F4E8"), box(440, 0, 420, 320, "w", "Слабые стороны", "#FDE8E2"),
      box(0, 340, 420, 320, "o", "Возможности", "#E5ECFD"), box(440, 340, 420, 320, "t", "Угрозы", "#FFF4CC"),
    ],
  },
  {
    id: "week", name: "План недели", hint: "Семь дней по колонкам",
    build: () => columns(["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], 220, 560),
  },
  {
    id: "journey", name: "Путь клиента", hint: "Этапы и ощущения клиента",
    build: () => {
      const st = ["Узнал", "Выбрал", "Купил", "Пользуется", "Рекомендует"];
      const out: Sk[] = [];
      st.forEach((s, i) => {
        out.push(box(i * 250, 0, 230, 70, `j${i}`, s, "#DFE5FB", true));
        if (i) out.push(arrow(`j${i - 1}`, `j${i}`, i * 250 - 20, 35, i * 250, 35));
        out.push(sticky(i * 250 + 25, 100, "Что делает", STICKY_COLORS[0].bg, undefined, 180));
        out.push(sticky(i * 250 + 25, 300, "Что чувствует", STICKY_COLORS[2].bg, undefined, 180));
      });
      return out;
    },
  },
];

/** Приветственная доска нового пользователя. */
export function welcomeSkeleton(): Sk[] {
  return [
    text(0, -70, "Это доска: тяните, рисуйте, соединяйте", 28),
    sticky(0, 0, "Двойной щелчок по полю — новый текст", STICKY_COLORS[0].bg, "w1"),
    sticky(240, 0, "Стрелку тяните от края стикера к другому", STICKY_COLORS[1].bg, "w2"),
    sticky(480, 0, "Перетащите заметку из списка слева прямо сюда", STICKY_COLORS[3].bg, "w3"),
    arrow("w1", "w2", 182, 90, 238, 90),
    frame("f1", "Первые шаги", ["w1", "w2", "w3"]),
  ];
}
