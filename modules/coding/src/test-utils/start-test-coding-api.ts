import { startTestAPI } from '@heynixie/api/test-utils';
import invariant from 'tiny-invariant';
import { codingProjections } from '../projection/coding-projections';
import { codingRecordTopics } from '../record/coding-record-topics';
import { writeTaskSessionNames } from '../session/write-task-session-names';
import type { WiredTestCoding } from './wire-test-coding';
import { wireTestCoding } from './wire-test-coding';

type StartTestAPI = typeof startTestAPI;

// The API of a nixie whose config has the coding section: the coding runner runs on a fake adapter,
// the coding and trigger records fold, and an approval chain names the session that a task binds.
export async function startTestCodingAPI(
  ...args: Parameters<StartTestAPI>
): Promise<Awaited<ReturnType<StartTestAPI>> & { readonly coding: WiredTestCoding }> {
  const [settings, options] = args;
  const wired: { coding: WiredTestCoding | null } = { coding: null };

  const holder: { context: Awaited<ReturnType<StartTestAPI>>['context'] | null } = {
    context: null,
  };

  const api = await startTestAPI(settings, {
    ...options,
    features: [...(options?.features ?? []), 'coding'],
    projections: [...(options?.projections ?? []), ...codingProjections],
    recordTopics: [...(options?.recordTopics ?? []), codingRecordTopics],
    wireRunner: (base) => {
      wired.coding = wireTestCoding(base);

      return wired.coding.definition;
    },
    extend: (base) => ({
      ...options?.extend?.(base),
      readChainSessions: async (taskIDs) => {
        invariant(holder.context, 'the test API has started');

        const names = await writeTaskSessionNames(holder.context, taskIDs);

        return new Map([...names].map(([taskID, id]) => [taskID, { kind: 'coding', id }]));
      },
    }),
  });

  holder.context = api.context;

  invariant(wired.coding, 'the test API wires the coding runner');

  return Object.assign(api, { coding: wired.coding });
}
