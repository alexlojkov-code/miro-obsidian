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

/** Раздел (фрейм) с цветом: подложку цвета доска дорисует сама. */
function section(id: string, name: string, x: number, y: number, w: number, h: number, color: string | null, order: number, children: string[]): Sk {
  return {
    type: "frame", id, name, x, y, width: w, height: h, children,
    strokeColor: "#bbb", strokeWidth: 2, roughness: 0, roundness: null, backgroundColor: "transparent",
    customData: { color, order },
  };
}

const SEC = { yellow: "#FFF5D1", green: "#E1F3E6", pink: "#FDE6DF", blue: "#E3EAFF", lilac: "#F0E6FA", gray: "#ECEEF2" };
const ST = { yellow: STICKY_COLORS[0].bg, green: STICKY_COLORS[1].bg, pink: STICKY_COLORS[2].bg, blue: STICKY_COLORS[3].bg, lilac: STICKY_COLORS[4].bg };

/** Колонки-разделы со стикерами внутри. */
function lanes(cols: { name: string; color: string | null; stickies: { text: string; bg: string }[] }[], o: number, colW = 340, h = 720, size = 260): Sk[] {
  const out: Sk[] = [];
  cols.forEach((c, i) => {
    const x = 40 + i * (colW + 40);
    const ids: string[] = [];
    c.stickies.forEach((st, k) => {
      const id = `l${i}s${k}`;
      ids.push(id);
      out.push(sticky(x + (colW - size) / 2, 80 + k * (size + 24), st.text, st.bg, id, size));
    });
    out.push(section(`l${i}`, c.name, x, 40, colW, h, c.color, o + i, ids));
  });
  return out;
}

export type TemplateId = "blank" | "kanban" | "retro" | "mindmap" | "swot" | "week" | "journey";

/** build(o): o — с какого номера считать порядок разделов (при вставке в доску — после имеющихся). */
export const TEMPLATES: { id: TemplateId; name: string; hint: string; build: (o?: number) => Sk[] }[] = [
  { id: "blank", name: "Пустая доска", hint: "Чистое поле", build: () => [] },
  {
    id: "kanban", name: "Канбан", hint: "Задачи по колонкам: сделать, в работе, готово",
    build: (o = 0) => lanes([
      { name: "Сделать", color: SEC.gray, stickies: [{ text: "Новая задача", bg: ST.yellow }, { text: "Ещё задача", bg: ST.yellow }] },
      { name: "В работе", color: SEC.blue, stickies: [{ text: "Задача в работе", bg: ST.blue }] },
      { name: "Готово", color: SEC.green, stickies: [{ text: "Готовая задача", bg: ST.green }] },
    ], o),
  },
  {
    id: "retro", name: "Ретроспектива", hint: "Что получилось, что мешало, что делаем дальше",
    build: (o = 0) => lanes([
      { name: "Было хорошо", color: SEC.green, stickies: [{ text: "Что получилось?", bg: ST.green }] },
      { name: "Можно лучше", color: SEC.pink, stickies: [{ text: "Что мешало?", bg: ST.pink }] },
      { name: "Что сделаем", color: SEC.blue, stickies: [{ text: "Кто, что и к какому сроку", bg: ST.blue }] },
    ], o),
  },
  {
    id: "mindmap", name: "Карта мыслей", hint: "Идея в центре, ветки вокруг",
    build: (o = 0) => {
      const ox = 80, oy = 120;
      const n = (id: string, x: number, y: number, label: string, bg = "transparent") => box(ox + x, oy + y, 200, 70, id, label, bg, true);
      const els: Sk[] = [
        box(ox + 400, oy + 260, 240, 90, "c", "Главная идея", "#DFE5FB", true),
        n("a1", 40, 60, "Ветка 1", "#FFF5D1"), n("a2", 800, 60, "Ветка 2", "#E1F3E6"),
        n("a3", 40, 470, "Ветка 3", "#FDE6DF"), n("a4", 800, 470, "Ветка 4", "#F0E6FA"),
        arrow("c", "a1", ox + 400, oy + 285, ox + 240, oy + 110), arrow("c", "a2", ox + 640, oy + 285, ox + 800, oy + 110),
        arrow("c", "a3", ox + 400, oy + 325, ox + 240, oy + 500), arrow("c", "a4", ox + 640, oy + 325, ox + 800, oy + 500),
      ];
      return [...els, section("mm", "Карта мыслей", 40, 40, 1120, 700, null, o, ["c", "a1", "a2", "a3", "a4"])];
    },
  },
  {
    id: "swot", name: "SWOT", hint: "Сильные и слабые стороны, возможности и угрозы",
    build: (o = 0) => {
      const q = [
        { id: "s", name: "Сильные стороны", c: SEC.green, st: ST.green, hint: "Что у нас получается лучше других?" },
        { id: "w", name: "Слабые стороны", c: SEC.pink, st: ST.pink, hint: "Где мы проигрываем?" },
        { id: "o", name: "Возможности", c: SEC.blue, st: ST.blue, hint: "Что на рынке можно использовать?" },
        { id: "t", name: "Угрозы", c: SEC.yellow, st: ST.yellow, hint: "Что может нам помешать?" },
      ];
      const out: Sk[] = [];
      q.forEach((v, i) => {
        const x = 40 + (i % 2) * 560, y = 40 + Math.floor(i / 2) * 420;
        out.push(sticky(x + 30, y + 40, v.hint, v.st, `${v.id}1`, 220));
        out.push(section(v.id, v.name, x, y, 520, 380, v.c, o + i, [`${v.id}1`]));
      });
      return out;
    },
  },
  {
    id: "week", name: "План недели", hint: "Семь дней по колонкам",
    build: (o = 0) => lanes(["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"].map((d, i) => ({
      name: d, color: i < 5 ? SEC.gray : SEC.yellow, stickies: [],
    })), o, 260, 600),
  },
  {
    id: "journey", name: "Путь клиента", hint: "Этапы: что клиент делает и что чувствует",
    build: (o = 0) => lanes(["Узнал", "Выбрал", "Купил", "Пользуется", "Рекомендует"].map((d) => ({
      name: d, color: SEC.lilac, stickies: [{ text: "Что делает", bg: ST.yellow }, { text: "Что чувствует", bg: ST.pink }],
    })), o, 260, 520, 200),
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
