import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { ModelsConversion, ProfileChange } from './types.ts';

const PHASE_ONE_GAP = 'v2 has no per-task model choice yet';

// What of v1's models section v2 can hold, as models operations, and what it can't, each named by
// its v1 key and never by its value. No credential reference is read: every v2 profile runs on the
// deployment's own model binding.
export function collectModelsConversion(models: unknown): ModelsConversion {
  if (!isRecord(models)) {
    return {
      profiles: [],
      roles: { conversation: null, task: null },
      unrepresentable: [
        { what: 'models', detail: 'the v1 config has no models section, so nothing was read' },
      ],
    };
  }

  const unrepresentable: ConversionItem[] = [];
  const profiles: ProfileChange[] = [];
  const v1Profiles = isRecord(models['profiles']) ? models['profiles'] : {};

  for (const [profileID, profile] of Object.entries(v1Profiles)) {
    const change = pickProfileChange(profileID, profile);

    if ('detail' in change) {
      unrepresentable.push(change);
    } else {
      profiles.push(change);
    }
  }

  const roles = isRecord(models['roles']) ? models['roles'] : {};

  if (roles['activity'] !== undefined) {
    unrepresentable.push({
      what: 'models.roles.activity',
      detail: 'v2 has no activity role, so no activity call runs on a model',
    });
  }

  const selectable = isRecord(models['selectable']) ? models['selectable'] : {};

  for (const name of Object.keys(selectable)) {
    unrepresentable.push({ what: `models.selectable.${name}`, detail: PHASE_ONE_GAP });
  }

  // v1 applied its limits whether or not the file wrote them, so they are always listed.
  unrepresentable.push({
    what: 'models.limits',
    detail:
      "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
  });

  return {
    profiles,
    roles: { conversation: pickRoleName(roles['conversation']), task: pickRoleName(roles['task']) },
    unrepresentable,
  };
}

const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh']);

// One v1 profile as the input of models.set-profile, or why v2 can't hold it.
function pickProfileChange(profileID: string, profile: unknown): ProfileChange | ConversionItem {
  const what = `models.profiles.${profileID}`;

  if (!isRecord(profile)) {
    return { what, detail: 'the profile is not a map of settings' };
  }

  if (profile['provider_pin'] !== undefined) {
    return { what, detail: 'v2 has no provider pin, which routes requests through one provider' };
  }

  const effort = profile['effort'];

  if (typeof effort !== 'string' || !EFFORTS.has(effort)) {
    return {
      what,
      detail: 'v2 takes the effort low, medium, high or xhigh, and this profile sets another',
    };
  }

  const dropped = ['images', 'tool_search'].filter((key) => profile[key] !== undefined);
  const cacheLifetime = profile['cache_ttl'] === '1h' ? 'long' : 'short';

  return {
    profileID,
    input: {
      profileID,
      model: profile['model'],
      effort,
      cacheLifetime,
      contextWindow: profile['context_window'],
      prices: isRecord(profile['prices']) ? profile['prices'] : null,
      api: profile['api'],
      baseURL: profile['base_url'],
      credential: pickCredentialKind(profile),
    },
    dropped,
    isUnpriced: !isRecord(profile['prices']),
  };
}

// A plan login is the plan of the profile's API; anything else is an API key. The account a ChatGPT
// plan signs in with comes from the deployment's binding.
function pickCredentialKind(profile: Readonly<Record<string, unknown>>): string {
  if (profile['plan_login'] !== true) {
    return 'api_key';
  }

  return profile['api'] === 'anthropic-messages' ? 'claude_plan' : 'chatgpt_plan';
}

function pickRoleName(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
