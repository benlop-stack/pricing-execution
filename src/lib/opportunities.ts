import { cacheLife } from "next/cache";
import { loadDataset } from "./data/load";
import { discover, type DiscoveryResult } from "./discovery";

/** Discovery results for the sample dataset, computed once at build time. */
export async function getDiscovery(): Promise<DiscoveryResult> {
  "use cache";
  cacheLife("max");
  return discover(loadDataset());
}
