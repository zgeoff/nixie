// The moments whose offer of a note you answered in this browser. Text that this page never wrote reads
// as none.
export function parseAnsweredOffers(text: string | null): readonly string[] {
  if (text === null) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(text);

    return Array.isArray(parsed)
      ? parsed.filter((one): one is string => typeof one === 'string')
      : [];
  } catch {
    return [];
  }
}
