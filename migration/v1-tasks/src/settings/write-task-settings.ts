import type {
  ConversionItem,
  ConversionResult,
  ConversionSession,
} from '@heynixie/v1-import/extension';
import type { ConversionOutcome } from '../types';
import { hasSetValue } from './has-set-value';
import { pickWakeLimit } from './pick-wake-limit';
import { readV1TaskSettings } from './read-v1-task-settings';

interface SettingItem {
  readonly list: ConversionOutcome['list'];
  readonly item: ConversionItem;
}

const DROPPED_LIMITS: SettingItem = {
  list: 'unrepresentable',
  item: {
    what: 'v1 task run limits',
    detail:
      "the limits that v1's config set on the turns and dollars of a task run don't come over, because a task in v2 has no limit on turns or dollars",
  },
};

// Sets how many times in a row threads may wake each other, as the owner, and names what else v1's
// config set for tasks.
export async function writeTaskSettings(
  session: ConversionSession,
  v1ConfigFile: string | null,
): Promise<readonly SettingItem[]> {
  const settings = await readV1TaskSettings(v1ConfigFile);

  if (settings.kind === 'not-given') {
    return [];
  }

  if (settings.kind === 'unreadable') {
    return [
      { list: 'unrepresentable', item: { what: 'v1 task settings', detail: settings.detail } },
    ];
  }

  const wakeLimit = await writeWakeLimit(session, settings.hopLimit);

  return [
    ...(hasSetValue(settings.taskRun) ? [DROPPED_LIMITS] : []),
    ...(wakeLimit === null ? [] : [wakeLimit]),
  ];
}

const WAKE_LIMIT_WHAT = 'v1 setting tasks.messaging.hopLimit';

async function writeWakeLimit(
  session: ConversionSession,
  hopLimit: unknown,
): Promise<SettingItem | null> {
  const picked = pickWakeLimit(hopLimit);

  if (picked.kind === 'none') {
    return null;
  }

  if (picked.kind === 'unreadable') {
    return { list: 'unrepresentable', item: { what: WAKE_LIMIT_WHAT, detail: picked.detail } };
  }

  const result = await session.act('owner', 'tasks.set-wake-limit', { times: picked.times });

  return pickWakeLimitItem(result, picked.times);
}

function pickWakeLimitItem(result: ConversionResult, times: number): SettingItem {
  if (result.kind === 'done') {
    return {
      list: 'applied',
      item: {
        what: WAKE_LIMIT_WHAT,
        detail: `set to ${String(times)}, how many times in a row the conversation and tasks may wake each other`,
      },
    };
  }

  if (result.kind === 'asked') {
    return {
      list: 'pending',
      item: {
        what: WAKE_LIMIT_WHAT,
        detail: `waits for the owner as question ${result.questionShortID}`,
      },
    };
  }

  return {
    list: 'unrepresentable',
    item: {
      what: WAKE_LIMIT_WHAT,
      detail: `v2 doesn't take ${String(times)}, so it keeps its own default. ${result.kind}: ${result.detail}`,
    },
  };
}
