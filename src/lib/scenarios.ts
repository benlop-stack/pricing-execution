import { cacheLife } from "next/cache";
import { loadDataset } from "./data/load";
import { discover } from "./discovery";
import { buildScenarioBase } from "./scenario/build";
import type { ScenarioBase } from "./scenario/types";

export const PRICE_BOOK_ID = "price-book";

/** Starting data for one scenario page, computed at build time. */
export async function getScenarioBase(id: string): Promise<ScenarioBase | null> {
  "use cache";
  cacheLife("max");
  const data = loadDataset();
  if (id === PRICE_BOOK_ID) return buildScenarioBase(data, null);
  const opp = discover(data).opportunities.find((o) => o.id === id);
  return opp ? buildScenarioBase(data, opp) : null;
}
