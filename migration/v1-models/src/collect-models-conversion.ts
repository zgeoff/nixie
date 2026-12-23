import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { pickProfileChoice } from './pick-profile-choice.ts';
import type { ModelChange, ModelsConversion } from './types.ts';

// What of v1's models section v2 can hold, as inputs of models.choose, and what it can't, each named
// by its v1 key and never by its value. No credential reference is read, so the user connects each
// provider again.
export function collectModelsConversion(models: unknown): ModelsConversion {
  if (!isRecord(models)) {
    return {
      changes: [],
      unrepresentable: [
        { what: 'models', detail: 'the v1 config has no models section, so nothing was read' },
      ],
    };
  }

  const unrepresentable: ConversionItem[] = [];
  const changes: ModelChange[] = [];
  const profiles = isRecord(models['profiles']) ? models['profiles'] : {};
  const roles = isRecord(models['roles']) ? models['roles'] : {};

  const named = new Set<unknown>();

  // Each profile that can't come over is reported once, whoever names it.
  const refused = new Map<string, string>();

  const addUse = (
    what: string,
    profileID: unknown,
    buildInput: (choice: Readonly<Record<string, string>>) => ModelChange['input'],
  ): void => {
    named.add(profileID);

    if (typeof profileID !== 'string' || profiles[profileID] === undefined) {
      unrepresentable.push({ what, detail: 'the profile it names is not in the config' });

      return;
    }

    const picked = pickProfileChoice(profiles[profileID]);

    if (picked.kind === 'none') {
      refused.set(profileID, picked.detail);

      if (what !== `models.profiles.${profileID}`) {
        unrepresentable.push({ what, detail: "the profile it names didn't come over" });
      }

      return;
    }

    changes.push({ what, input: buildInput(picked.choice), provider: picked.provider });
  };

  for (const role of ['conversation', 'task'] as const) {
    if (roles[role] !== undefined) {
      addUse(`models.roles.${role}`, roles[role], (choice) => ({ [role]: choice }));
    }
  }

  const selectable = isRecord(models['selectable']) ? models['selectable'] : {};

  for (const [name, entry] of Object.entries(selectable)) {
    const selected = isRecord(entry) ? entry : {};
    const description = selected['description'];
    const about = typeof description === 'string' ? description : '';

    addUse(`models.selectable.${name}`, selected['profile'], (choice) => ({
      taskModels: { [name]: { choice, about, asksFirst: true } },
    }));
  }

  // A profile that nothing names stays one that a task can be given, and asks first.
  for (const profileID of Object.keys(profiles).filter((id) => !named.has(id))) {
    addUse(`models.profiles.${profileID}`, profileID, (choice) => ({
      taskModels: {
        [profileID]: { choice, about: `${choice['model'] ?? ''}, from v1.`, asksFirst: true },
      },
    }));
  }

  for (const [profileID, detail] of refused) {
    unrepresentable.push({ what: `models.profiles.${profileID}`, detail });
  }

  return { changes, unrepresentable: [...unrepresentable, ...collectGaps(roles)] };
}

function collectGaps(roles: Readonly<Record<string, unknown>>): ConversionItem[] {
  const activity =
    roles['activity'] === undefined
      ? []
      : [
          {
            what: 'models.roles.activity',
            detail: 'v2 has no activity role, so no activity call runs on a model',
          },
        ];

  return [
    ...activity,

    // v1 applied its limits whether or not the file wrote them, so they are always listed.
    {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
    },
  ];
}
