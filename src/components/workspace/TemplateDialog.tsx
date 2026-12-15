"use client";
import { useEffect, useState } from "react";
import { TEMPLATES, type TemplateId } from "@/lib/templates";

export function TemplateDialog({ onClose, onPick }: { onClose: () => void; onPick: (id: TemplateId, title: string) => void }) {
  const [title, setTitle] = useState("");
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="tpl-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="tpl-h">Новая доска</h2>
        <p>Назовите и выберите, с чего начать.</p>
        <label className="field" style={{ marginBottom: 14 }}><span>Название</span>
          <input className="input" autoFocus value={title} maxLength={200} placeholder="Новая доска" onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") onPick("blank", title || "Новая доска"); }} />
        </label>
        <div className="tpl-grid">
          {TEMPLATES.map((t) => (
            <button key={t.id} className="tpl" onClick={() => onPick(t.id, title.trim() || (t.id === "blank" ? "Новая доска" : t.name))}>
              <b>{t.name}</b><small>{t.hint}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
