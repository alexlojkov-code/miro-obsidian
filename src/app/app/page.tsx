import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { Workspace } from "@/components/workspace/Workspace";
export const metadata = { title: "Miro/Obsidian" };
export default async function Page() {
  const user = await getUser();
  if (!user) redirect("/login");
  return <Workspace user={{ name: user.name, email: user.email }} />;
}
