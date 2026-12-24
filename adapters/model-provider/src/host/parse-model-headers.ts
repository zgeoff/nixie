import type { ProviderSites } from '../providers/types.ts';

type ParsedHeaders =
  | { readonly kind: 'taken'; readonly headers: Headers }
  | { readonly kind: 'refused'; readonly reason: string };

// The headers that turn on features of a provider, with each value that nixie sends.
const FEATURES: ReadonlyMap<string, readonly string[]> = new Map([
  ['anthropic-version', ['2023-06-01']],
  [
    'anthropic-beta',
    [
      'claude-code-20250219',
      'oauth-2025-04-20',
      'interleaved-thinking-2025-05-14',
      'mid-conversation-output-config-2026-07-01',
      'thinking-binding-controls-2026-08-01',
      'inline-tools-2026-09-15',
    ],
  ],
  ['openai-beta', ['responses=experimental']],
]);

// The other headers that the provider package sets. They describe the client and name the conversation.
const PLAIN_HEADERS = [
  'accept',
  'anthropic-dangerous-direct-browser-access',
  'originator',
  'session-id',
  'user-agent',
  'x-app',
  'x-client-request-id',
  'x-session-id',
  'x-stainless-arch',
  'x-stainless-lang',
  'x-stainless-os',
  'x-stainless-package-version',
  'x-stainless-retry-count',
  'x-stainless-runtime',
  'x-stainless-runtime-version',
  'x-stainless-timeout',
];

// The headers to send for a guest's request, or why it may not go out. Any other header stays here,
// because it describes the guest's own connection or is one that nixie never sends.
export function parseModelHeaders(
  asked: Headers,
  credentialHeader: ProviderSites['placement']['header'],
): ParsedHeaders {
  const headers = new Headers({ 'content-type': 'application/json' });

  for (const name of [credentialHeader, ...PLAIN_HEADERS]) {
    const value = asked.get(name);

    if (value !== null) {
      headers.set(name, value);
    }
  }

  for (const [name, known] of FEATURES) {
    const value = asked.get(name);

    if (value === null) {
      continue;
    }

    const features = value.split(',').map((feature) => feature.trim());

    if (!features.every((feature) => known.includes(feature))) {
      return { kind: 'refused', reason: `nixie never sends such an ${name} header` };
    }

    headers.set(name, features.join(','));
  }

  return { kind: 'taken', headers };
}
