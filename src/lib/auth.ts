import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db, schema } from "@/db";
import { createWelcome } from "@/server/welcome";

/** Вход по почте и паролю. Почтового сервиса пока нет — подтверждение почты и сброс пароля выключены. */
export const auth = betterAuth({
  appName: "Miro/Obsidian",
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
  session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
    },
  },
  advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for", "x-real-ip"] } },
  databaseHooks: {
    user: {
      create: {
        // Новый пользователь сразу видит пример заметки и доски, а не пустой экран.
        after: async (u) => {
          try { await createWelcome(u.id); } catch (e) { console.error("welcome", e); }
        },
      },
    },
  },
  plugins: [nextCookies()],
});
