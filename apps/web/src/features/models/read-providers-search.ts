interface ProvidersSearch {
  readonly account?: string;
  readonly provider?: string;
}

// The open account or provider from the address bar. Anything but text opens the list.
export function readProvidersSearch(search: Record<string, unknown>): ProvidersSearch {
  const account = search['account'];
  const provider = search['provider'];

  return {
    ...(typeof account === 'string' ? { account } : {}),
    ...(typeof provider === 'string' ? { provider } : {}),
  };
}
