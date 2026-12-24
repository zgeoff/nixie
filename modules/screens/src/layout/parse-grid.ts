import { BACKGROUND_NAMES, LAYOUT_LIMITS, background } from '@heynixie/screen-page';
import type { GridPayload, GridRegion } from '../events/constants.ts';

export interface RegionInput {
  readonly region: string;
  readonly column: number;
  readonly row: number;
  readonly columnSpan?: number | undefined;
  readonly rowSpan?: number | undefined;
  readonly background?: string | undefined;
}

export interface GridInput {
  readonly columns: readonly string[];
  readonly rows: readonly string[];
  readonly regions: readonly RegionInput[];
}

export type PlacedRegion = Omit<GridRegion, 'regionID'>;

export type ParsedGrid =
  | {
      readonly kind: 'grid';
      readonly grid: Pick<GridPayload, 'columns' | 'rows'> & {
        readonly regions: readonly PlacedRegion[];
      };
    }
  | { readonly kind: 'bad'; readonly reason: string };

// The grid that a call asks for, or the first thing wrong with it.
export function parseGrid(input: GridInput): ParsedGrid {
  const regions = input.regions.map((region) => ({
    region: region.region,
    column: region.column,
    row: region.row,
    columnSpan: region.columnSpan ?? 1,
    rowSpan: region.rowSpan ?? 1,
    background: background.safeParse(region.background).data ?? null,
  }));

  const reason =
    findTrackIssue('columns', input.columns, LAYOUT_LIMITS.columns) ??
    findTrackIssue('rows', input.rows, LAYOUT_LIMITS.rows) ??
    findRegionsIssue(input.regions) ??
    findPlacementIssue(regions, input.columns.length, input.rows.length);

  return reason === null
    ? { kind: 'grid', grid: { columns: [...input.columns], rows: [...input.rows], regions } }
    : { kind: 'bad', reason };
}

const TRACK = /^(?:[1-9]|1[0-2])fr$/u;

function findTrackIssue(axis: string, tracks: readonly string[], max: number): string | null {
  if (tracks.length === 0 || tracks.length > max) {
    return `A layout takes 1 to ${String(max)} ${axis}.`;
  }

  const bad = tracks.find((track) => !TRACK.test(track));

  return bad === undefined
    ? null
    : `The ${axis} take a whole number of fr from 1 to 12, such as 2fr, and ${bad} is not one.`;
}

const REGION_NAME = /^[a-z0-9-]{1,32}$/u;

function findRegionsIssue(regions: readonly RegionInput[]): string | null {
  if (regions.length > LAYOUT_LIMITS.regions) {
    return `A layout takes up to ${String(LAYOUT_LIMITS.regions)} regions.`;
  }

  const names = regions.map((region) => region.region);
  const unnamed = names.find((name) => !REGION_NAME.test(name));

  if (unnamed !== undefined) {
    return `The region name ${unnamed} is not 1 to 32 characters of a-z, 0-9 and hyphens.`;
  }

  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  if (repeated !== undefined) {
    return `The region name ${repeated} is used twice.`;
  }

  const odd = regions.find(
    (region) => region.background !== undefined && !background.safeParse(region.background).success,
  );

  return odd === undefined
    ? null
    : `The background ${String(odd.background)} of the region ${odd.region} is none of ${BACKGROUND_NAMES.join(', ')}, and not #rrggbb.`;
}

function findPlacementIssue(
  regions: readonly PlacedRegion[],
  columnCount: number,
  rowCount: number,
): string | null {
  const taken = new Map<string, string>();

  for (const region of regions) {
    if (!isInside(region, columnCount, rowCount)) {
      return `The region ${region.region} does not sit inside the ${String(columnCount)} by ${String(rowCount)} grid.`;
    }

    for (const cell of listCells(region)) {
      const owner = taken.get(cell);

      if (owner !== undefined) {
        return `The regions ${owner} and ${region.region} overlap.`;
      }

      taken.set(cell, region.region);
    }
  }

  return null;
}

function isInside(region: PlacedRegion, columnCount: number, rowCount: number): boolean {
  const numbers = [region.column, region.row, region.columnSpan, region.rowSpan];

  return (
    numbers.every((value) => Number.isInteger(value) && value >= 1) &&
    region.column + region.columnSpan - 1 <= columnCount &&
    region.row + region.rowSpan - 1 <= rowCount
  );
}

function listCells(region: PlacedRegion): readonly string[] {
  return Array.from({ length: region.columnSpan }, (_column, right) =>
    Array.from(
      { length: region.rowSpan },
      (_row, down) => `${String(region.column + right)}:${String(region.row + down)}`,
    ),
  ).flat();
}
