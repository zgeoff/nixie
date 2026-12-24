import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { collectWindowChanges } from './collect-window-changes.ts';
import { collectOwnModels } from './own-models/collect-own-models.ts';
import { pickProfileChoice } from './pick-profile-choice.ts';
import type { ModelChange, ModelsConversion } from './types.ts';

// v1 applied its limits whether or not the file wrote them, so they are always listed.
const V1_LIMITS: ConversionItem = {
  what: 'models.limits',
  detail:
    "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
};

// v1 kept every task off such an entry. v2 can start one there once the user says yes, so it tells them.
const NOW_ASKS =
  'v1 started no task by this name. v2 lets the assistant ask for it, and asks you before a task starts on it: remove it in the app to keep every task off it';

// What of v1's models section v2 can hold, as the owner's own changes, and what it can't, each named
// by its v1 key and never by its value, but for a model whose price the user has to pick. No
// credential reference is read, so the user connects each provider again.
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
    askedAs: string | null = null,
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

    changes.push({
      what,
      operation: 'models.choose',
      input: buildInput(picked.choice),
      provider: picked.provider,
      ...(askedAs === null ? {} : { note: { what: askedAs, detail: NOW_ASKS } }),
    });
  };

  // v1's activity line is one of the small requests.
  for (const [v1Role, role] of [
    ['conversation', 'conversation'],
    ['task', 'task'],
    ['activity', 'small'],
  ] as const) {
    if (roles[v1Role] !== undefined) {
      addUse(`models.roles.${v1Role}`, roles[v1Role], (choice) => ({ [role]: choice }));
    }
  }

  const selectable = isRecord(models['selectable']) ? models['selectable'] : {};

  for (const [name, entry] of Object.entries(selectable)) {
    const selected = isRecord(entry) ? entry : {};
    const description = selected['description'];
    const about = typeof description === 'string' ? description : '';

    // An ask that isn't plainly off keeps the entry from starting a task by itself.
    const asksFirst = selected['ask'] !== undefined && selected['ask'] !== false;
    const what = `models.selectable.${name}`;
    const askedAs = asksFirst ? `${what}.ask` : null;

    addUse(
      what,
      selected['profile'],
      (choice) => ({ taskModels: { [name]: { choice, about, asksFirst } } }),
      askedAs,
    );
  }

  // The profiles whose models come across.
  const kept = { ...profiles };

  // No task could use a profile that nothing names, so it asks first.
  for (const profileID of Object.keys(profiles).filter((id) => !named.has(id))) {
    const what = `models.profiles.${profileID}`;

    // v1 kept the names of its profiles and of its list apart, and v2 has one set of names.
    if (Object.hasOwn(selectable, profileID)) {
      unrepresentable.push({
        what,
        detail:
          "nothing in v1 named this profile, and a model in v1's list has its name, so it didn't come over: add it in the app under another name if you want it",
      });

      delete kept[profileID];
      continue;
    }

    addUse(
      what,
      profileID,
      (choice) => ({
        taskModels: {
          [profileID]: {
            choice,
            about: 'A model that v1 had, and that nothing there named.',
            asksFirst: true,
          },
        },
      }),
      `${what}.ask`,
    );
  }

  for (const [profileID, detail] of refused) {
    unrepresentable.push({ what: `models.profiles.${profileID}`, detail });
  }

  const own = collectOwnModels(kept);
  const windows = collectWindowChanges(kept, roles, selectable);

  return {
    changes: [...own, ...changes, ...windows.changes],
    unrepresentable: [...unrepresentable, ...windows.unrepresentable, V1_LIMITS],
  };
}
