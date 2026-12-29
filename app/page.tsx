import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Desk } from "@/components/desk";
import { loadOverview } from "@/lib/indmoney";
import { requireViewer } from "@/lib/viewer";
import type { Overview } from "@/lib/types";

async function readOverview(): Promise<Overview | null> {
  await connection();
  try {
    return await loadOverview();
  } catch {
    return null;
  }
}

async function LiveDesk() {
  await connection();
  const denied = await requireViewer(await headers());
  if (denied) {
    return <p className="p-6 text-sm text-muted-foreground">Sign in to open the US session desk.</p>;
  }
  const overview = await readOverview();
  return <Desk initialOverview={overview} />;
}

export default function Home() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading the US desk…</p>}>
      <LiveDesk />
    </Suspense>
  );
}
