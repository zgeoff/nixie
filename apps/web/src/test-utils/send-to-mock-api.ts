import { runMockAPIRequest } from '../mocks/run-mock-api-request';

// A link's fetch that answers from the mock API, with no network between.
export function sendToMockAPI(url: string, init: RequestInit): Promise<Response> {
  return runMockAPIRequest(new Request(url, init));
}
