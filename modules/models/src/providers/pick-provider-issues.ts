import type { PartIssue, PartReport } from '@heynixie/kernel';

export interface CheckedProvider {
  readonly id: string;
  readonly name: string;
  readonly isConnected: boolean;

  // Whether its sign-in ended.
  readonly isEnded: boolean;

  // Whether it refused the credential, with no request since that the credential got through. It stays
  // so past the time after which nixie tries the credential again.
  readonly isRefused: boolean;
}

// One issue for each connected provider that only you can put right.
export function pickProviderIssues(providers: readonly CheckedProvider[]): PartReport {
  const [first, ...rest] = providers.flatMap((provider): PartIssue[] => {
    if (!provider.isConnected || !(provider.isEnded || provider.isRefused)) {
      return [];
    }

    const text = provider.isEnded
      ? `${provider.name} ended its sign-in.`
      : `${provider.name} refused its key.`;

    return [{ key: provider.id, text, needsUser: true }];
  });

  return first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] };
}
