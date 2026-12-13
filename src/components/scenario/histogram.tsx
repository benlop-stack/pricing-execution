"use client";

import { useState } from "react";
import { money } from "@/lib/format";

/** Column chart: number of accounts per price-change bucket. One series, so no legend. */
export function Histogram({ data }: { data: { label: string; accounts: number; revenue: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.accounts));
  const H = 140;

  return (
    <div className="relative mt-4" role="img" aria-label={data.map((d) => `${d.label}: ${d.accounts} accounts`).join("; ")}>
      <div className="flex items-end gap-2 border-b border-slate-200" style={{ height: H + 22 }}>
        {data.map((d, i) => {
          const h = d.accounts ? Math.max(3, (d.accounts / max) * H) : 0;
          return (
            <div
              key={d.label}
              className="relative flex h-full flex-1 flex-col items-center justify-end"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <span className="mb-1 text-xs tabular-nums text-slate-600">{d.accounts || ""}</span>
              <div
                className="w-6 rounded-t transition-[height] duration-150"
                style={{ height: h, background: "#257de0", opacity: hover === null || hover === i ? 1 : 0.55 }}
              />
              {hover === i && (
                <div className="pointer-events-none absolute bottom-full z-10 mb-1 w-max rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
                  <div className="font-medium">{d.label}</div>
                  <div className="text-slate-600">
                    {d.accounts} account{d.accounts === 1 ? "" : "s"} · {money(d.revenue)} sales
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-2">
        {data.map((d) => (
          <div key={d.label} className="flex-1 text-center text-xs text-slate-500">
            {d.label}
          </div>
        ))}
      </div>
    </div>
  );
}
