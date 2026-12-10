export const destinationKeywords = ['@known', '@self', '@task'] as const;

export type DestinationKeyword = (typeof destinationKeywords)[number];

export function isDestinationKeyword(pattern: string): pattern is DestinationKeyword {
  return destinationKeywords.some((keyword) => keyword === pattern);
}
