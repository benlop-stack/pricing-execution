import Link from "next/link";
import { RequiresData } from "@/components/workspace/provider";
import { notFound } from "next/navigation";
import { getDiscovery } from "@/lib/opportunities";
import { getScenarioBase, PRICE_BOOK_ID } from "@/lib/scenarios";
import { Workbench } from "@/components/scenario/workbench";

export async function generateStaticParams() {
  const d = await getDiscovery();
  return [{ id: PRICE_BOOK_ID }, ...d.opportunities.map((o) => ({ id: o.id }))];
}

export default async function ScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = await getScenarioBase(id);
  if (!base) notFound();

  return (
    <RequiresData>
    <div className="mx-auto max-w-7xl px-6 py-8">
      <Link href="/scenarios" className="text-sm text-slate-500 hover:text-slate-900">
        ← All scenarios
      </Link>
      <Workbench base={base} />
    </div>
    </RequiresData>
  );
}
