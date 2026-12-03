import type { Clock } from '@heynixie/clock';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildHiddenUUIDs } from '../../utils/build-hidden-uuids';
import { makeInputRecorder } from '../../utils/make-input-recorder';
import { buildMomentCaller } from '../build-moment-caller';
import { renderMomentRefusal } from '../render-moment-refusal';
import type { MomentStore } from '../store/build-moment-store';
import { momentInputSchema } from './moment-input-schema';

const keepArguments = z.object({
  firstEventID: z.string(),
  lastEventID: z.string(),
  title: z.string(),
});

export function buildMomentKeepTool(
  moments: Pick<MomentStore, 'keep' | 'readWeekCount'>,
  clock: Pick<Clock, 'now'>,
): ToolDefinition {
  return {
    name: 'moment.keep',
    description:
      'Keeps a stretch of this conversation whole as a moment, so you or a later model can ' +
      'read it again in its own words, and returns its momentID. Use it where a rule was set ' +
      'or a hard case was decided, so the reason behind a fact survives. Write no reflection ' +
      'now: on a later turn, read the moment again with moment.read, then add your reading ' +
      'with moment.edit. The result counts the moments kept in the last 7 days across every ' +
      'task, and the count never stops a keep.',
    input: {
      type: 'object',
      properties: {
        firstEventID: momentInputSchema.firstEventID,
        lastEventID: momentInputSchema.lastEventID,
        title: momentInputSchema.title,
      },
      required: ['firstEventID', 'lastEventID', 'title'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        momentID: { type: 'string' },
        keptThisWeek: { type: 'integer' },
        reflection: { type: 'string', enum: ['pending'] },
      },
      required: ['momentID', 'keptThisWeek', 'reflection'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['title'],
      results: { momentID: 'owner_data', keptThisWeek: 'owner_data', reflection: 'owner_data' },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['title']),
    run: async (call, context) => {
      const input = keepArguments.parse(call.input);

      const kept = await moments.keep({
        caller: buildMomentCaller(context),
        thread: context.run.thread,
        firstSequence: Number(input.firstEventID),
        lastSequence: Number(input.lastEventID),
        title: input.title,
      });

      if (kept.status === 'refused') {
        return { status: 'error', message: renderMomentRefusal(kept.reason) };
      }

      const count = await moments.readWeekCount(clock.now());

      return {
        status: 'ok',
        result: { momentID: kept.shortID, keptThisWeek: count.total, reflection: 'pending' },
        record: { momentID: kept.shortID, version: kept.version, keptThisWeek: count.total },
        ...buildHiddenUUIDs([[kept.shortID, kept.momentID]]),
      };
    },
  };
}
