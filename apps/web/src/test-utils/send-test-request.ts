// The request sender a test gives a client. It reads the global `fetch` when it sends, so a mock
// server that patches `fetch` in a preload still answers.
export function sendTestRequest(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}
