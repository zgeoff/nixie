import type { Effort, ModelPrices, PictureLimits, ProviderProfile } from '../types.ts';
import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { pickPlainHTTPIssue } from './pick-plain-http-issue.ts';
import type { ModelSource, ProviderSites } from './types.ts';

interface DeploymentProviderOptions {
  // Tells one server at home from another. It is kept with the user's choice, so it never changes.
  // home when left out.
  readonly id?: string;

  // What the user reads for it.
  readonly name?: string;
  readonly profile: ProviderProfile;
  readonly contextWindow: number;

  // The private range that the address resolves in. Left out, a private IPv4 address in the base URL
  // names itself.
  readonly within?: string;

  // Reads the key from where the deployment keeps it. Left out, the model takes none.
  readonly readKey?: () => Promise<string>;

  // What the deployment calls the setting that names the key's file.
  readonly keySetting?: string;

  // The last day the key works, as YYYY-MM-DD.
  readonly lastDay?: string;
  readonly prices?: ModelPrices;

  // What one request to the model carries. Left out, the agent's own limits, and null for a model that
  // sees no picture.
  readonly pictures?: PictureLimits | null;
}

// nixie takes the key from the deployment, so there is nothing for the user to connect.
interface DeploymentKey {
  readonly kind: 'deployment';
  readonly sites: ProviderSites;
  readonly readKey: () => Promise<string>;
  readonly keySetting?: string;
  readonly lastDay?: string;
}

const EFFORTS = ['medium', 'low', 'high', 'xhigh', 'max'] as const satisfies readonly Effort[];

// The model at home: one model at an address that only the deployment gives.
export function createDeploymentProvider(
  options: DeploymentProviderOptions,
): ModelSource<DeploymentKey | { readonly kind: 'none' }> {
  const profile = options.profile;
  const readKey = options.readKey;

  const provider = buildProvider<DeploymentKey | { readonly kind: 'none' }>({
    id: options.id ?? 'home',
    name: options.name ?? 'Your own model server',
    connect:
      readKey === undefined
        ? { kind: 'none' }
        : {
            kind: 'deployment',
            sites: buildSites(profile),
            readKey,
            ...(options.keySetting === undefined ? {} : { keySetting: options.keySetting }),
            ...(options.lastDay === undefined ? {} : { lastDay: options.lastDay }),
          },
    models: [
      {
        id: profile.model,
        name: profile.model,
        contextWindow: options.contextWindow,
        efforts: [profile.effort, ...EFFORTS.filter((effort) => effort !== profile.effort)],
        rates: options.prices ?? null,
        ...(options.pictures === undefined ? {} : { pictures: options.pictures }),
      },
    ],
    route: { api: profile.api, baseURL: profile.baseURL, credential: profile.credential },
    unlisted: { contextWindow: options.contextWindow },
    ...(profile.maxTokens === undefined ? {} : { maxTokens: profile.maxTokens }),
  });

  const reaches =
    options.within === undefined
      ? provider.reaches
      : { origin: provider.reaches.origin, within: options.within };

  const issue = pickPlainHTTPIssue({
    baseURL: profile.baseURL,
    within: reaches.within,
    hasKey: readKey !== undefined,
  });

  if (issue !== null) {
    throw new Error(issue);
  }

  return { ...provider, reaches };
}
