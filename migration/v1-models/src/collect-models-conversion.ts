import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { ModelsConversion, ProfileChoice } from './types.ts';

const PHASE_ONE_GAP = 'v2 has no per-task model choice yet';

// What of v1's models section v2 can hold, as models operations, and what it can't, each named by
// its v1 key and never by its value. No credential reference is read: the user connects each provider in
// the app.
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
  const profiles: ProfileChoice[] = [];
  const v1Profiles = isRecord(models['profiles']) ? models['profiles'] : {};

  for (const [profileID, profile] of Object.entries(v1Profiles)) {
    const change = pickProfileChoice(profileID, profile);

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

const DROPPED = ['images', 'tool_search', 'cache_ttl', 'provider_pin'];

// One v1 profile as a choice of models.choose, or why v2 can't hold it.
function pickProfileChoice(profileID: string, profile: unknown): ProfileChoice | ConversionItem {
  const what = `models.profiles.${profileID}`;

  if (!isRecord(profile)) {
    return { what, detail: 'the profile is not a map of settings' };
  }

  const provider = pickProvider(profile);

  if (provider === null) {
    return { what, detail: "v2 knows no provider at this profile's base_url" };
  }

  const effort = profile['effort'];

  if (typeof effort !== 'string' || !EFFORTS.has(effort)) {
    return {
      what,
      detail: 'v2 takes the effort low, medium, high or xhigh, and this profile sets another',
    };
  }

  return {
    profileID,
    choice: { provider, model: profile['model'], effort },
    dropped: DROPPED.filter((key) => profile[key] !== undefined),
  };
}

const PROVIDERS: ReadonlyMap<string, string> = new Map([
  ['api.anthropic.com', 'anthropic-key'],
  ['api.openai.com', 'openai-key'],
  ['openrouter.ai', 'openrouter'],
]);

// The provider a v1 profile ran on, by its address and whether it signed in to a plan.
function pickProvider(profile: Readonly<Record<string, unknown>>): string | null {
  const baseURL = profile['base_url'];
  const host = typeof baseURL === 'string' ? (URL.parse(baseURL)?.hostname ?? null) : null;

  if (profile['plan_login'] === true) {
    return profile['api'] === 'anthropic-messages' ? 'claude-plan' : 'chatgpt-plan';
  }

  return PROVIDERS.get(host ?? '') ?? null;
}

function pickRoleName(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
