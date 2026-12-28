import { connection } from "next/server";
import { credentialStatus } from "@/lib/credentials";

export async function GET() {
  await connection();
  return Response.json(credentialStatus());
}
