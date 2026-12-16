"use client";
import { useEffect, useState } from "react";
import { api } from "./api";
import { useWs } from "./Workspace";
import * as I from "./icons";

/** Ссылка «только просмотр» на заметку, доску или базу. */
export function ShareDialog({ kind, id, title, what, onClose }: { kind: "note" | "board"; id: string; title: string; what: string; onClose: () => void }) {
  const ws = useWs();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  useEffect(() => {
    api<{ share: { token: string } | null }>(`/api/shares?kind=${kind}&id=${id}`).then((r) => setToken(r.share?.token ?? null)).catch((e) => { ws.toast((e as Error).message); onClose(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const url = token ? `${location.origin}/s/${token}` : "";

  async function create() {
    setBusy(true);
    try { const r = await api<{ share: { token: string } }>("/api/shares", { body: { kind, id } }); setToken(r.share.token); await copy(`${location.origin}/s/${r.share.token}`); }
    catch (e) { ws.toast((e as Error).message); }
    finally { setBusy(false); }
  }
  async function off() {
    setBusy(true);
    try { await api("/api/shares", { method: "DELETE", body: { kind, id } }); setToken(null); setConfirmOff(false); ws.toast("Ссылка отключена — по ней больше ничего не открыть"); }
    catch (e) { ws.toast((e as Error).message); }
    finally { setBusy(false); }
  }
  async function copy(u = url) {
    try { await navigator.clipboard.writeText(u); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* выделим поле — скопируют сами */ }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog share-dialog" role="dialog" aria-modal="true" aria-labelledby="sh-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="sh-h">Поделиться: «{title}»</h2>
        {token === undefined ? <p>Загружаю…</p> : token === null ? (
          <>
            <p>Кто угодно со ссылкой сможет открыть {what} без входа. Править не сможет. Ссылку можно отключить в любой момент.</p>
            <div className="share-actions">
              <button className="btn primary" disabled={busy} onClick={() => void create()}><I.IShare width={16} />Создать ссылку</button>
              <button className="btn ghost" onClick={onClose}>Отмена</button>
            </div>
          </>
        ) : (
          <>
            <p>Открыть по ссылке может кто угодно, кому вы её отправите. Править нельзя, ваши изменения видны сразу.</p>
            <div className="share-link">
              <input className="input" readOnly value={url} aria-label="Ссылка для просмотра" onFocus={(e) => e.currentTarget.select()} />
              <button className="btn primary" onClick={() => void copy()}>{copied ? "Скопировано" : "Копировать"}</button>
            </div>
            <div className="share-actions">
              <a className="btn ghost" href={url} target="_blank" rel="noopener noreferrer"><I.IOpen width={15} />Открыть как гость</a>
              <div style={{ flex: 1 }} />
              {confirmOff ? (
                <span className="share-confirm" role="group" aria-label="Отключить ссылку">
                  Отключить? Старая ссылка перестанет открываться.
                  <button className="btn sm danger" disabled={busy} onClick={() => void off()}>Отключить</button>
                  <button className="btn sm ghost" onClick={() => setConfirmOff(false)}>Нет</button>
                </span>
              ) : <button className="btn ghost danger" onClick={() => setConfirmOff(true)}>Отключить ссылку</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
