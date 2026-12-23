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

// Why a feature may not add these to the address of the provider's page, or null.
export function findParamsRefusal(params: Readonly<Record<string, string>> = {}): string | null {
  const own = Object.keys(params).find((name) => OWN_PARAMS.has(name.toLowerCase()));

  return own === undefined ? null : `only nixie sets ${own} on the address of a sign-in`;
}
