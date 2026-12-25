export interface WindowGeometry {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly isViewable: boolean;
}

// Reads what xwininfo prints for a window: where its client area sits on the display, its size, and
// whether it is mapped. Output with no size is null.
export function parseWindowGeometry(output: string): WindowGeometry | null {
  const x = findNumber(output, 'Absolute upper-left X');
  const y = findNumber(output, 'Absolute upper-left Y');
  const width = findNumber(output, 'Width');
  const height = findNumber(output, 'Height');

  if (x === null || y === null || width === null || height === null) {
    return null;
  }

  return { x, y, width, height, isViewable: findLast(output, 'Map State') === 'IsViewable' };
}

function findNumber(output: string, label: string): number | null {
  const value = findLast(output, label);

  return value === null || !/^-?\d+$/u.test(value) ? null : Number(value);
}

// The window's title stands before every value, and can hold lines that read like one, so the last
// line with a label counts.
function findLast(output: string, label: string): string | null {
  const lines = [...output.matchAll(new RegExp(`^\\s*${label}:\\s*(?<value>\\S+)\\s*$`, 'gmu'))];

  return lines.at(-1)?.groups?.['value'] ?? null;
}
