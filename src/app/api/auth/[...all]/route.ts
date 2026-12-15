import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { dbReady } from "@/db";

const h = toNextJsHandler(auth);
export async function GET(req: Request) { await dbReady(); return h.GET(req); }
export async function POST(req: Request) { await dbReady(); return h.POST(req); }
