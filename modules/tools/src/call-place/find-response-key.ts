import type { KeptResponse } from './types';

export function findResponseKey(
  responses: readonly KeptResponse[],
  toolUseID: string,
): string | null {
  return responses.find((response) => response.toolUseIDs.includes(toolUseID))?.key ?? null;
}
