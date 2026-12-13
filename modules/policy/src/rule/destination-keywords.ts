export const destinationKeywords = ['@known', '@owner', '@assistant', '@task'] as const;

// Existing rules and snapshots use @self for the owner's places.
export type DestinationKeyword = (typeof destinationKeywords)[number] | '@self';

export function isDestinationKeyword(pattern: string): pattern is DestinationKeyword {
  return pattern === '@self' || destinationKeywords.some((keyword) => keyword === pattern);
}
