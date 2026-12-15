import { defineConfig } from "drizzle-kit";

// Одни миграции и для PGlite (локально), и для Neon (сервер).
export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema.ts",
  dialect: "postgresql",
});
