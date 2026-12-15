import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/**
 * Доступ к встроенным действиям Excalidraw (выравнивание, группы, слои, отмена…).
 * Публичный API их не отдаёт, но keyTest зарегистрированного действия получает
 * экземпляр приложения — ловим его одним служебным нажатием.
 */
type Action = { name: string };
export type ExApp = {
  actionManager: { actions: Record<string, Action>; executeAction: (a: Action, source?: string, value?: unknown) => void };
};

const apps = new WeakMap<ExcalidrawImperativeAPI, ExApp>();

function root(host: HTMLElement | null): EventTarget {
  return host?.querySelector(".excalidraw") ?? document;
}

export function getApp(ex: ExcalidrawImperativeAPI, host: HTMLElement | null): ExApp | null {
  const known = apps.get(ex);
  if (known) return known;
  let app: ExApp | null = null;
  ex.registerAction({
    name: "moBridge", label: "moBridge", trackEvent: false, perform: () => false,
    keyTest: (e: KeyboardEvent, _s: unknown, _els: unknown, a: unknown) => {
      if (e.key === "MoBridge") app = a as ExApp;
      return false;
    },
  } as never);
  root(host).dispatchEvent(new KeyboardEvent("keydown", { key: "MoBridge", bubbles: true }));
  if (app) apps.set(ex, app);
  return app;
}

/** Выполнить встроенное действие по имени. false — такого нет. */
export function runAction(ex: ExcalidrawImperativeAPI | null, host: HTMLElement | null, name: string, value?: unknown): boolean {
  if (!ex) return false;
  const app = getApp(ex, host);
  const a = app?.actionManager.actions[name];
  if (!app || !a) return false;
  app.actionManager.executeAction(a, "api", value ?? null);
  return true;
}

/** Нажать клавишу «внутри» доски, например Enter — начать писать в выделенном стикере. */
export function pressKey(host: HTMLElement | null, key: string, opts: KeyboardEventInit = {}) {
  root(host).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
}
