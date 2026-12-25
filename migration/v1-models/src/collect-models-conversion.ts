import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { collectWindowChanges } from './collect-window-changes.ts';
import { findListedModel } from './find-listed-model.ts';
import { collectOwnModels } from './own-models/collect-own-models.ts';
import { pickProfileChoice } from './pick-profile-choice.ts';
import type { ModelChange, ModelsConversion } from './types.ts';

// v1 applied its limits whether or not the file wrote them, so they are always listed.
const V1_LIMITS: ConversionItem = {
  what: 'models.limits',
  detail:
    "v1's day and month turn limits, written or default, don't come over: v2 has no setting for them. To keep its unanswered request limit or its model calls per turn, set NIXIE_UNANSWERED_REQUESTS or NIXIE_MODEL_CALLS_PER_TURN. Its task run limits convert through the tasks importer",
};

// What of v1's models section v2 can hold, as the owner's own changes, and what it can't, each named
// by its v1 key and never by its value, since a misplaced key could sit in one. No credential
// reference is read, so the user connects each provider again.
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
  const listed = isRecord(models['selectable']) ? models['selectable'] : {};
  const selectable: Record<string, unknown> = {};

  // The profiles that a role or a task model takes across.
  const used: Record<string, unknown> = {};

  // Each profile that can't come over is reported once, whoever names it.
  const refused = new Map<string, string>();

  // The profiles whose effort their model doesn't take here.
  const otherEfforts = new Set<string>();

  const addUse = (
    what: string,
    profileID: unknown,
    buildInput: (choice: Readonly<Record<string, string>>) => ModelChange['input'],
  ): void => {
    if (typeof profileID !== 'string' || profiles[profileID] === undefined) {
      unrepresentable.push({ what, detail: 'the profile it names is not in the config' });

      return;
    }

    const picked = pickProfileChoice(profiles[profileID]);

    if (picked.kind === 'none') {
      refused.set(profileID, picked.detail);
      unrepresentable.push({ what, detail: "the profile it names didn't come over" });

      return;
    }

    used[profileID] = profiles[profileID];

    const { effort, ...usual } = picked.choice;
    const listedModel = findListedModel(picked.provider, picked.choice['model'] ?? '');
    const isTaken = listedModel === null || listedModel.efforts.some((each) => each === effort);
    const choice = isTaken ? picked.choice : usual;

    if (!isTaken) {
      otherEfforts.add(profileID);
    }

    changes.push({
      what,
      operation: 'models.choose',
      input: buildInput(choice),
      provider: picked.provider,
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

  for (const [name, entry] of Object.entries(listed)) {
    const selected = isRecord(entry) ? entry : {};
    const what = `models.selectable.${name}`;

    // v1 kept every task off an entry whose ask isn't plainly off.
    if (selected['ask'] !== undefined && selected['ask'] !== false) {
      unrepresentable.push({
        what,
        detail:
          "its ask kept every v1 task off it, and v2 has no such mark, so it didn't come over: add it in the app if a task may use it",
      });
    } else {
      const description = selected['description'];
      const about = typeof description === 'string' ? description : '';

      selectable[name] = entry;

      addUse(what, selected['profile'], (choice) => ({
        taskModels: { [name]: { choice, about } },
      }));
    }
  }

  const named = new Set<unknown>([
    ...Object.values(roles),
    ...Object.values(listed).map((entry) => (isRecord(entry) ? entry['profile'] : undefined)),
  ]);

  for (const profileID of Object.keys(profiles).filter((id) => !named.has(id))) {
    unrepresentable.push({
      what: `models.profiles.${profileID}`,
      detail:
        "nothing in v1 named this profile, so it didn't come over: add its model in the app if you want it",
    });
  }

  for (const [profileID, detail] of refused) {
    unrepresentable.push({ what: `models.profiles.${profileID}`, detail });
  }

  for (const profileID of otherEfforts) {
    unrepresentable.push({
      what: `models.profiles.${profileID}.effort`,
      detail:
        "v2's list has no such effort for its model, so the model came over at its usual one: pick another in the app",
    });
  }

  const own = collectOwnModels(used);
  const windows = collectWindowChanges(used, roles, selectable);

  return {
    changes: [...own, ...changes, ...windows.changes],
    unrepresentable: [...unrepresentable, ...windows.unrepresentable, V1_LIMITS],
  };
}
