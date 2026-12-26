import type { GridPayload } from '../events/constants.ts';

// The name of a region in a grid, or null once the grid was forgotten.
export function pickRegionName(grid: GridPayload | null, regionID: string): string | null {
  return grid?.regions.find((region) => region.regionID === regionID)?.region ?? null;
}
