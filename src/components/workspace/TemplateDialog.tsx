"use client";
import { useEffect, useMemo, useState } from "react";
import { TEMPLATES, type TemplateId } from "@/lib/templates";

type Sk = { type: string; x?: number; y?: number; width?: number; height?: number; backgroundColor?: string; customData?: { color?: string | null; sticky?: boolean }; points?: number[][] };

/** Миниатюра шаблона: разделы, стикеры, блоки и связи в масштабе. */
function Preview({ id }: { id: TemplateId }) {
  const els = useMemo(() => TEMPLATES.find((t) => t.id === id)!.build() as Sk[], [id]);
  if (!els.length) return <svg className="tpl-prev" viewBox="0 0 160 96" aria-hidden><rect x="1" y="1" width="158" height="94" rx="6" className="tp-empty" /></svg>;
  const boxes = els.filter((e) => e.width && e.height);
  const minX = Math.min(...boxes.map((e) => e.x!)), minY = Math.min(...boxes.map((e) => e.y!));
  const maxX = Math.max(...boxes.map((e) => e.x! + e.width!)), maxY = Math.max(...boxes.map((e) => e.y! + e.height!));
  const k = Math.min(148 / (maxX - minX), 84 / (maxY - minY));
  const ox = (160 - (maxX - minX) * k) / 2 - minX * k, oy = (96 - (maxY - minY) * k) / 2 - minY * k;
  const order = [...els].sort((a, b) => (a.type === "frame" ? -1 : 0) - (b.type === "frame" ? -1 : 0));
  return (
    <svg className="tpl-prev" viewBox="0 0 160 96" aria-hidden>
      {order.map((e, i) => {
        if (e.type === "arrow" && e.points) {
          const [, [dx, dy]] = e.points;
          return <line key={i} x1={e.x! * k + ox} y1={e.y! * k + oy} x2={(e.x! + dx) * k + ox} y2={(e.y! + dy) * k + oy} className="tp-arrow" />;
        }
        if (!e.width || !e.height) return null;
        const frame = e.type === "frame";
        const fill = frame ? e.customData?.color ?? "transparent" : e.backgroundColor && e.backgroundColor !== "transparent" ? e.backgroundColor : "#fff";
        return <rect key={i} x={e.x! * k + ox} y={e.y! * k + oy} width={e.width * k} height={e.height * k} rx={frame ? 3 : e.customData?.sticky ? 1 : 2}
          fill={fill} className={frame ? "tp-frame" : e.customData?.sticky ? "tp-sticky" : "tp-box"} />;
      })}
    </svg>
  );
}

/** Новая доска из шаблона или (insert) вставка шаблона в открытую доску. */
export function TemplateDialog({ onClose, onPick, insert = false }: { onClose: () => void; onPick: (id: TemplateId, title: string) => void; insert?: boolean }) {
  const [title, setTitle] = useState("");
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const list = insert ? TEMPLATES.filter((t) => t.id !== "blank") : TEMPLATES;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog tpl-dialog" role="dialog" aria-modal="true" aria-labelledby="tpl-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="tpl-h">{insert ? "Добавить шаблон" : "Новая доска"}</h2>
        <p>{insert ? "Шаблон встанет в середину экрана отдельными разделами." : "Назовите и выберите, с чего начать."}</p>
        {!insert && (
          <label className="field" style={{ marginBottom: 14 }}><span>Название</span>
            <input className="input" autoFocus value={title} maxLength={200} placeholder="Новая доска" onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") onPick("blank", title || "Новая доска"); }} />
          </label>
        )}
        <div className="tpl-grid">
          {list.map((t, i) => (
            <button key={t.id} className="tpl" autoFocus={insert && i === 0} onClick={() => onPick(t.id, title.trim() || (t.id === "blank" ? "Новая доска" : t.name))}>
              <Preview id={t.id} />
              <b>{t.name}</b><small>{t.hint}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
