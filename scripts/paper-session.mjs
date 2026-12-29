const base = process.env.DESK_URL?.trim() || "http://127.0.0.1:45217";
const intervalMs = 30_000;

async function cycle() {
  const response = await fetch(`${base}/api/paper`, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
  });
  const body = await response.json().catch(() => ({}));
  const note = body.cycle?.note || body.error || `HTTP ${response.status}`;
  console.log(`${new Date().toISOString()} ${note}`);
}

console.log(`Paper session polling ${base}. Live orders stay off.`);
await cycle();
setInterval(() => {
  cycle().catch((error) => {
    console.log(error instanceof Error ? error.message : "Paper cycle failed");
  });
}, intervalMs);
