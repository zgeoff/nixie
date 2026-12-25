// The address of an operation's connection, on the origin that served the page.
export function buildConnectionURL(origin: string, operation: string, input: unknown): string {
  const url = new URL(`/rpc/connect/${operation}`, origin);

  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  url.searchParams.set('input', JSON.stringify(input));

  return url.href;
}
