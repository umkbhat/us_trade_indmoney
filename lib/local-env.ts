import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

function publishedHost(): boolean {
  return Boolean(process.env.CURSOR_APP_ID?.trim());
}

function upsertLine(contents: string, name: string, value: string): string {
  const line = `${name}=${value}`;
  const pattern = new RegExp(`^${name}=.*$`, "m");
  if (pattern.test(contents)) return contents.replace(pattern, line);
  const prefix = contents.length === 0 || contents.endsWith("\n") ? contents : `${contents}\n`;
  return `${prefix}${line}\n`;
}

async function writeEnvFile(file: string, name: string, value: string): Promise<void> {
  let current = "";
  try {
    current = await readFile(file, "utf8");
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    if (code !== "ENOENT") throw error;
  }
  const next = upsertLine(current, name, value);
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, next, { encoding: "utf8", mode: 0o600 });
  await rename(temp, file);
}

export async function writeLocalAccessToken(token: string): Promise<void> {
  if (publishedHost() || !token) return;
  process.env.IND_MONEY_ACCESS_TOKEN = token;

  const root = process.cwd();
  const envFile = path.join(root, ".env");
  const localFile = path.join(root, ".env.local");
  await writeEnvFile(envFile, "IND_MONEY_ACCESS_TOKEN", token);

  try {
    await readFile(localFile, "utf8");
    await writeEnvFile(localFile, "IND_MONEY_ACCESS_TOKEN", token);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    if (code !== "ENOENT") throw error;
  }
}
