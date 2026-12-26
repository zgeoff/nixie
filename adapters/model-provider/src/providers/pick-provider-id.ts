import type { ProviderProfile } from '../types.ts';

// Which provider a model of a deployment's settings or of the version before runs at. A key or a plan
// at an address that none of them has, such as a gateway's, is the model at home.
export function pickProviderID(
  profile: Pick<ProviderProfile, 'api' | 'baseURL' | 'credential'>,
): string {
  const kind = profile.credential.kind;

  if (kind === 'chatgpt_plan') {
    return 'chatgpt-plan';
  }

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

  return kind === 'claude_plan' ? 'claude-plan' : 'anthropic-key';
}
