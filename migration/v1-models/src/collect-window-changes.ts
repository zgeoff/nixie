import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { findListedModel } from './find-listed-model.ts';
import { pickProfileChoice } from './pick-profile-choice.ts';
import type { ModelChange, ModelsConversion } from './types.ts';

// The least that models.choose takes.
const LEAST_WINDOW = 50_000;

// The window of each role that v1 kept below what its model holds. v1 kept it in the profile, and
// ran tasks on the conversation's when no profile was theirs.
export function collectWindowChanges(
  profiles: Readonly<Record<string, unknown>>,
  roles: Readonly<Record<string, unknown>>,
): ModelsConversion {
  const changes: ModelChange[] = [];
  const unrepresentable: ConversionItem[] = [];

  for (const role of ['conversation', 'task'] as const) {
    const profileID = roles[role] ?? roles['conversation'];
    const profile = typeof profileID === 'string' ? profiles[profileID] : undefined;
    const picked = pickProfileChoice(profile);
    const tokens = isRecord(profile) ? profile['context_window'] : undefined;

    if (picked.kind === 'none' || typeof tokens !== 'number') {
      continue;
    }

    const most = pickMostTokens(profiles, picked.provider, picked.choice['model'] ?? '');
    const what = `models.roles.${role}.context_window`;

    if (tokens < most && tokens < LEAST_WINDOW) {
      unrepresentable.push({ what, detail: 'v2 takes no window below 50,000 tokens' });
    } else if (tokens < most) {
      changes.push({
        what,
        operation: 'models.choose',
        input: { contextWindows: { [role]: tokens } },
        provider: picked.provider,
      });
    }
  }

  return { changes, unrepresentable };
}

// What the model holds: as the shipped list has it, or the most that a profile of v1's gave it.
function pickMostTokens(
  profiles: Readonly<Record<string, unknown>>,
  provider: string,
  model: string,
): number {
  const windows = Object.values(profiles).map((profile) => {
    const picked = pickProfileChoice(profile);

    const isSame =
      picked.kind === 'choice' && picked.provider === provider && picked.choice['model'] === model;

    return isSame && isRecord(profile) ? Number(profile['context_window']) : 0;
  });

  return findListedModel(provider, model)?.contextWindow ?? Math.max(0, ...windows);
}
