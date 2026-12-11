export const money = (x: number, compact = false) => {
  if (compact && Math.abs(x) >= 1_000_000) return `$${(x / 1_000_000).toFixed(1)}M`;
  if (compact && Math.abs(x) >= 10_000) return `$${(x / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
};

export const pct = (x: number, dp = 1, signed = false) => `${signed && x > 0 ? "+" : ""}${(x * 100).toFixed(dp)}%`;

export const date = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
