export interface TapWords {
  readonly screen: string;
  readonly region: string;
  readonly instanceID: string;
  readonly instance: string;
  readonly revision: number | string;
  readonly name: string;
  readonly data: string | null;
}

// A tap as whoever reads it hears of it. The assistant also reads which instance and revision sent it.
export function formatTap(tap: TapWords, reader: 'assistant' | 'user'): string {
  const source =
    reader === 'user' ? '' : ` (instance ${tap.instanceID}, revision ${String(tap.revision)})`;

  return [
    `The page ${tap.instance}${source} on the screen ${tap.screen}, in the region ${tap.region}, sent ${tap.name}.`,
    ...(tap.data === null ? [] : [`Its data: ${tap.data}`]),
  ].join('\n');
}
