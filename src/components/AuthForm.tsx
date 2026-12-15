"use client";
import { useState } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";

const ERRORS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Неверная почта или пароль",
  USER_ALREADY_EXISTS: "Эта почта уже зарегистрирована — войдите",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Эта почта уже зарегистрирована — войдите",
  PASSWORD_TOO_SHORT: "Пароль короче 8 символов",
  INVALID_EMAIL: "Проверьте адрес почты",
};

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    setBusy(true);
    setError("");
    const res = signup
      ? await authClient.signUp.email({ email, password, name: String(f.get("name") ?? "").trim() || email.split("@")[0] })
      : await authClient.signIn.email({ email, password });
    if (res.error) {
      setBusy(false);
      const code = res.error.code ?? "";
      setError(res.error.status === 429 ? "Слишком много попыток. Подождите минуту." : ERRORS[code] ?? res.error.message ?? "Не получилось. Попробуйте ещё раз.");
      return;
    }
    location.href = "/app";
  }

  return (
    <main className="auth">
      <div className="auth-card">
        <Link href="/login" className="logo"><i aria-hidden />Miro/Obsidian</Link>
        <h1>{signup ? "Создать аккаунт" : "Вход"}</h1>
        <p className="lead">{signup ? "Заметки и доски будут доступны с любого устройства." : "Ваши заметки и доски ждут."}</p>
        <form onSubmit={onSubmit} noValidate>
          {signup && (
            <label className="field"><span>Имя</span>
              <input className="input" name="name" autoComplete="name" maxLength={80} />
            </label>
          )}
          <label className="field"><span>Почта</span>
            <input className="input" name="email" type="email" required autoComplete="email" inputMode="email" spellCheck={false} />
          </label>
          <label className="field"><span>Пароль{signup ? " — не короче 8 символов" : ""}</span>
            <input className="input" name="password" type="password" required minLength={8} autoComplete={signup ? "new-password" : "current-password"} />
          </label>
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="btn primary" disabled={busy}>{busy ? "Секунду…" : signup ? "Создать аккаунт" : "Войти"}</button>
        </form>
        <div className="alt">
          {signup ? <>Уже есть аккаунт? <Link href="/login">Войти</Link></> : <>Впервые здесь? <Link href="/signup">Создать аккаунт</Link></>}
        </div>
      </div>
    </main>
  );
}
