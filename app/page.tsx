import { Suspense } from "react";
import { connection } from "next/server";
import { Desk } from "@/components/desk";
import { loadOverview } from "@/lib/indmoney";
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
