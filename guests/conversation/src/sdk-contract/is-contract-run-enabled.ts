// A contract run needs its enable flag and a model credential. Without the credential,
// buildContractEnv throws, so the suite skips instead of failing.
export function isContractRunEnabled(
  source: Readonly<Record<string, string | undefined>>,
): boolean {
  const hasCredential = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'].some(
    (name) => (source[name] ?? '') !== '',
  );

  return source['NIXIE_SDK_CONTRACT'] === '1' && hasCredential;
}
