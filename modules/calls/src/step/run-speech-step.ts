import { readRecords, readThreadNewestFirst } from '@heynixie/log/records';
import { collectRecordSources } from '@heynixie/sessions/runner';
import type { CallStep } from '@heynixie/sessions/runner';
import { buildStepRunID, readCallTask } from '@heynixie/tasks/runner';
import type { StepResult } from '@heynixie/tasks/task';
import type { SkillSighting } from '@heynixie/tools/definition';
import { jsonObjectSchema } from '@heynixie/wire/loop';
import { startGoodbye } from '../hang-up/start-goodbye';
import { callHandedOffCodec } from '../record/call-handed-off-codec';
import type { CallsContext } from '../types';
import { writeCallCopies } from '../utils/write-call-copies';

export async function runSpeechStep(calls: CallsContext, step: CallStep): Promise<StepResult> {
  const input = step.input;

  const task = await readCallTask(step.context, input.taskID);

  const outcome: StepResult = {
    next: 'wait',
    records: [],
    acknowledged: input.inbox.map((entry) => entry.sequence),
    sessionBoundary: input.sessionBoundary,
    run: { activity: 'none' },
  };

  if (!task) {
    return outcome;
  }

  const callID = task.callID;
  const sessionID = calls.sessions.get(callID);

  for (const record of input.inbox) {
    if (record.kind !== 'task_message' || record.erasable.status !== 'readable') {
      continue;
    }

    const body = record.erasable.fields['body'];

    if (typeof body === 'string' && sessionID === undefined && calls.openings.has(callID)) {
      calls.runtime.briefs.set(callID, record.sequence);
    }

    if (typeof body !== 'string' || sessionID === undefined) {
      continue;
    }

    calls.speech?.inform?.(sessionID, `Background information only: ${JSON.stringify(body)}`);
  }

  const round = calls.runtime.rounds.get(callID);

  const hasApproved = await step.actions?.probePending(input.taskID);

  if (!step.startTools || (!round && hasApproved !== true)) {
    return outcome;
  }

  const record = input.inbox.find(
    (entry) =>
      entry.kind === callHandedOffCodec.kind &&
      callHandedOffCodec.decode(entry.payload).handOffID === round?.responseID,
  );

  if (!record && hasApproved !== true) {
    return outcome;
  }

  const active = () =>
    calls.runtime.rounds.get(callID) === round &&
    calls.sessions.get(callID) === sessionID &&
    step.invalidated?.aborted !== true &&
    !input.signal.aborted &&
    !input.interrupt.aborted;

  const records = [];

  for await (const entry of readThreadNewestFirst(step.context, input.taskID, [
    'owner_message',
    'task_message',
    'tool_result',
    'action.outcome',
  ])) {
    records.push(entry);
  }

  const policy = {
    context: 'conversation',
    definitionID: null,
    turnMessageSequence: records.find((entry) => entry.kind === 'owner_message')?.sequence ?? null,
    sources: collectRecordSources(records),
  };

  const tools = await calls.runtime.readTools?.();

  const allowed = new Set((tools ?? []).map((tool) => tool.name));

  const endpoint = await step.startTools([...allowed]);

  const taskRun =
    input.run === null
      ? undefined
      : { runID: input.run.runID, calls: input.run.opened.limits.calls };

  const token = endpoint.startStep(
    buildStepRunID(input),
    { key: sessionID ?? input.taskID, invalidatedThrough: 0, policy },
    taskRun,
  );

  const shown: SkillSighting[] = [];
  const results: { id: string; text: string }[] = [];

  try {
    if (hasApproved === true && step.actions) {
      const settled = await step.actions.run({
        lease: input.lease,
        runCall: (request) => endpoint.runApproved(token.token, request),
      });

      if (sessionID !== undefined && calls.sessions.get(callID) === sessionID) {
        for (const result of settled) {
          const [entry] = await readRecords(calls.log, {
            afterSequence: 0,
            sequences: [result.outcomeSequence],
            limit: 1,
          });

          calls.speech?.inform?.(
            sessionID,
            JSON.stringify({
              type: 'approval outcome',
              record: result.outcomeSequence,
              actionID: entry?.record.payload['actionID'],
              status: entry?.record.payload['status'],
              result:
                result.reply?.result ??
                'No result. Look up the recorded outcome before claiming success.',
            }),
          );
        }
      }
    }

    if (!round || !record || round.sessionID !== sessionID) {
      return outcome;
    }

    for (const [index, request] of round.requests.entries()) {
      if (!active()) {
        return outcome;
      }

      let text = 'The request was refused. Check the tool name and arguments.';

      if (calls.runtime.hangUps.has(callID) || !allowed.has(request.name)) {
        results.push({ id: request.id, text });
        continue;
      }

      try {
        const args = jsonObjectSchema.parse(JSON.parse(request.arguments));

        const result = await endpoint.runCall(
          token.token,
          {
            tool: request.name,
            input: args,
            callKey: `${String(record.sequence)}:${String(index)}`,
          },
          {
            turnStepKeys: [input.stepKey],
            skillsSeen: calls.runtime.skillsSeen.get(sessionID) ?? [],
            requireUncut: () => {
              if (!active()) {
                throw new Error('The speech turn ended');
              }

              return Promise.resolve();
            },
            writeBesideResult: (tx, _key, written) => {
              shown.push(...(written.settled.skillsShown ?? []));

              if (written.tool !== 'log.read' || written.settled.reply.kind !== 'typed') {
                return Promise.resolve();
              }

              const entries = written.settled.reply.result['entries'];

              if (!Array.isArray(entries)) {
                return Promise.resolve();
              }

              const sources = entries.flatMap((entry: unknown) => {
                if (typeof entry !== 'object' || entry === null || !('eventID' in entry)) {
                  return [];
                }

                return [Number(entry.eventID)];
              });

              return writeCallCopies(tx, calls.log, { result: written.sequence, sources });
            },
          },
        );

        text =
          result.content
            .flatMap((block) => (block.type === 'text' ? [block.text] : []))
            .join('\n') || JSON.stringify(result.structuredContent ?? {});

        if (text.length > 32_000) {
          text = 'The result is too long for a call. Ask for a smaller result.';
          shown.length = 0;
        }
      } catch {
        text = 'No confirmed outcome. Do not repeat an action to find out what happened.';
      }

      results.push({ id: request.id, text });
    }

    if (active()) {
      calls.runtime.rounds.delete(callID);

      const accepted = await calls.speech?.results?.(sessionID, round.responseID, results);

      if (accepted !== true || calls.sessions.get(callID) !== sessionID) {
        return outcome;
      }

      if (shown.length > 0) {
        calls.runtime.skillsSeen.set(sessionID, [
          ...(calls.runtime.skillsSeen.get(sessionID) ?? []),
          ...shown,
        ]);
      }

      if (calls.runtime.hangUps.has(callID)) {
        startGoodbye(calls, callID, 15_000);
      }
    }
  } finally {
    await token.stop();
    await endpoint.stop();
  }

  return outcome;
}
