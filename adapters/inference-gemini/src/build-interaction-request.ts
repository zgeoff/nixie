import { API_REVISION } from './constants.ts';

export function buildInteractionRequest(baseURL: string, input: object) {
  return {
    url: `${baseURL}/interactions`,
    method: 'POST' as const,
    headers: { 'content-type': 'application/json', 'api-revision': API_REVISION },
    body: JSON.stringify(input),
  };
}
