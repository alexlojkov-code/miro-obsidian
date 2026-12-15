import "server-only";
import { createBoard, createNote } from "./store";
import { welcomeSkeleton } from "@/lib/templates";

const WELCOME = `Здесь заметки и доски живут вместе.

## Заметки
- Пишите в Markdown: **жирный**, *курсив*, списки, \`код\`, > цитаты.
- Ссылка на другую заметку — в двойных скобках: [[Как связывать мысли]]. Если заметки ещё нет, щелчок создаст её.
- Теги ставятся через решётку: #идея, #проект/магазин.
- Внизу каждой заметки видно, кто на неё ссылается.

## Задачи
- [x] Создать аккаунт
- [ ] Написать первую заметку
- [ ] Положить её карточкой на доску «Первая доска»

## Быстрые клавиши
- ⌘K или Ctrl+K — поиск и команды
- ⌘N — новая заметка
- ⌘E — чтение ↔ правка
`;

const LINKING = `Ссылки превращают заметки в сеть. Откройте «Граф» слева, чтобы увидеть её целиком.

Обратная ссылка ведёт в [[Добро пожаловать]]. #идея`;

export async function createWelcome(userId: string) {
  await createNote(userId, { title: "Добро пожаловать", content: WELCOME });
  await createNote(userId, { title: "Как связывать мысли", content: LINKING });
  await createBoard(userId, { title: "Первая доска", scene: { elements: [], skeleton: welcomeSkeleton() } });
}
