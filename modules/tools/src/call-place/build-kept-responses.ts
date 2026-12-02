import type { KeptResponse } from './types';

// the responses whose tool uses a token keeps, newest last
const keptResponseCount = 8;

export function buildKeptResponses(
  responses: readonly KeptResponse[],
  responseKey: string,
  toolUseID: string,
): readonly KeptResponse[] {
  const current = responses.find((response) => response.key === responseKey);

  if (current !== undefined) {
    return responses.map((response) =>
      response === current
        ? { key: response.key, toolUseIDs: [...response.toolUseIDs, toolUseID] }
        : response,
    );
  }

  return [...responses, { key: responseKey, toolUseIDs: [toolUseID] }].slice(-keptResponseCount);
}
