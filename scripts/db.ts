/**
 * Команды базы (локально останавливайте dev-сервер: PGlite открывает папку базы одним процессом).
 *   pnpm db:migrate — применить миграции (PGlite или Neon, по DATABASE_URL)
 *   pnpm db:reset   — удалить локальную базу .data/pglite
 */
import { rm } from "node:fs/promises";
import path from "node:path";

try { process.loadEnvFile(".env.local"); } catch {}

const [cmd] = process.argv.slice(2);

async function main() {
  if (cmd === "reset") {
    if (process.env.DATABASE_URL) throw new Error("reset работает только с локальной PGlite");
    await rm(path.join(process.cwd(), ".data", "pglite"), { recursive: true, force: true });
    console.log("Локальная база удалена.");
    return;
  }
  const { db, dbReady, getDbKind } = await import("../src/db/index");
  if (cmd === "migrate") {
    if (getDbKind() === "neon") {
      const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
      await migrate(db as never, { migrationsFolder: "drizzle" });
    } else await dbReady();
    console.log(`Миграции применены (${getDbKind()}).`);
  } else console.log("Команды: migrate | reset");
  process.exit(0);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
