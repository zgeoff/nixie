import type { ProviderProfile } from '../types.ts';

export function pickProviderID(
  profile: Pick<ProviderProfile, 'api' | 'baseURL' | 'credential'>,
): string {
  const url = new URL(profile.baseURL);

  const address = `${url.origin}${url.pathname}`.replace(/\/+$/u, '');

  if (/^https:\/\/openrouter\.ai\/api(?:\/v1)?$/u.test(address)) {
    return 'openrouter';
  }

  if (profile.api === 'openai-responses') {
    return address === 'https://api.openai.com/v1' ? 'openai-key' : 'home';
  }

  if (address !== 'https://api.anthropic.com') {
    return 'home';
  }

  return profile.credential.kind === 'claude_plan' ? 'claude-plan' : 'anthropic-key';
}
