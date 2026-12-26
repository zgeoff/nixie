// What only nixie sets, and what would move the state and the code out of a return that it can read.
const OWN_PARAMS: ReadonlySet<string> = new Set([
  'client_id',
  'client_secret',
  'code_challenge',
  'code_challenge_method',
  'redirect_uri',
  'request',
  'request_uri',
  'resource',
  'response_mode',
  'response_type',
  'scope',
  'state',
]);

// Why these may not be on the address of the provider's page, or null. The address may come from the
// server itself, so what it holds already is judged like what a feature adds.
export function findParamsRefusal(
  authorizeURL: string,
  params: Readonly<Record<string, string>> = {},
): string | null {
  const names = [...(URL.parse(authorizeURL)?.searchParams.keys() ?? []), ...Object.keys(params)];
  const own = names.find((name) => OWN_PARAMS.has(name.toLowerCase()));

  return own === undefined ? null : `only nixie sets ${own} on the address of a sign-in`;
}
