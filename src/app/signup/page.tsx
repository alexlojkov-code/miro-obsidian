import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { AuthForm } from "@/components/AuthForm";
export const metadata = { title: "Регистрация — Miro/Obsidian" };
export default async function Page() {
  if (await getUser()) redirect("/app");
  return <AuthForm mode="signup" />;
}
