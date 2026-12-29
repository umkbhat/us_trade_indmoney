import { connection } from "next/server";
import { credentialStatus } from "@/lib/credentials";
import { privateJson, requireViewer } from "@/lib/viewer";

export async function GET(request: Request) {
  await connection();
  const denied = await requireViewer(request);
  if (denied) return denied;
  return privateJson(credentialStatus());
}
