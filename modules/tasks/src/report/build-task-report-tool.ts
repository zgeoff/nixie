import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { JSONObject } from '@heynixie/log/records';
import { buildSchemaParser, defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readOpenRun } from '../run/read-open-run';
import { taskRunReportRequestedCodec } from '../run/task-run-report-requested-codec';
import { readLeasedStepHop } from '../step/read-leased-step-hop';
import type { TasksContext } from '../types';
import { parseStepRunID } from '../utils/parse-step-run-id';
import { maxReportFieldCharacters, reportCallRefusals } from './report-call-refusals';
import { taskReportToolName } from './task-report-tool-name';
import type { ReportShape } from './types';

// The tool has one input schema for every task, with no report shape in it, because the registry
// holds one definition per tool name. The task's pinned shape checks the fields in the call.
// the fields of a call hold JSON, which the input schema checks as it parses them
const reportFields = z.record(z.string(), z.json());

export function buildTaskReportTool(
  context: Pick<TasksContext, 'clock' | 'definitions' | 'log'>,
): ToolDefinition {
  return defineTool({
    name: taskReportToolName,
    loaded: true,
    description:
      'Records your report, ends this run of your task, and returns the report ID. The ' +
      "report goes to whoever started the task, or as your task's definition says, unless " +
      'your task was started to send none, when nixie keeps it with the task. Use it ' +
      'once the work your brief or the latest message asks for is done, or cannot be done. ' +
      'To send news and keep working, use task.message. A run sends one report, and it ' +
      'ends once your turn is over. A task that stays open after its report reads the next ' +
      'message in its next run, so a report never stops anyone writing to you. nixie ' +
      'checks only that the fields match the report shape your task was started with, ' +
      'never that they are true, and refuses fields from a task with no report shape.',
    input: z.strictObject({
      summary: z
        .string()
        .min(1)
        .max(8000)
        .describe(
          'What you did and found, up to 8,000 characters, with the answer on the first ' +
            'line, because lists show only that line.',
        ),
      fields: z
        .looseObject({})
        .pipe(reportFields)
        .exactOptional()
        .describe(
          'The report fields your task declares, in its shape, up to 16,000 characters, ' +
            'such as { "price": 42 }. Leave it out when the task declares none.',
        ),
    }),
    output: z.strictObject({ reportID: z.string() }),
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: ['summary', 'fields'],
      results: { reportID: 'owner_data' },
    },
    execution: 'direct',

    // The summary and the fields sit in the request record's erasable fields, so a call record
    // never holds them.
    recordInput: () => ({}),

    run: async (call, tool): Promise<ToolOutcome> => {
      const input = call.input;
      const summary = input.summary.trim();

      if (summary === '') {
        return { status: 'error', message: reportCallRefusals.emptySummary };
      }

      const run = await readOpenRun(context.log.writer.db, tool.run.thread);

      if (run === null) {
        return { status: 'error', message: reportCallRefusals.noRun };
      }

      const fields = input.fields;
      const refusal = pickFieldsRefusal(run.opened.reportShape, fields);

      if (refusal !== null) {
        return { status: 'error', message: refusal };
      }

      return writeReportRequest(context, {
        taskID: tool.run.thread,
        stepRunID: tool.run.stepRunID ?? null,
        summary,
        fields,
      });
    },
  });
}

const noFields: JSONObject = {};

// The check reads only the call and the pinned shape, and fields left out count as an empty
// object, so a shape with no required field accepts a summary alone.
function pickFieldsRefusal(
  shape: ReportShape | null,
  fields: JSONObject | undefined,
): string | null {
  if (shape === null) {
    return fields === undefined ? null : reportCallRefusals.noShape;
  }

  const size = JSON.stringify(fields ?? noFields).length;

  if (size > maxReportFieldCharacters) {
    return reportCallRefusals.size.replace('{n}', String(size));
  }

  const checked = buildSchemaParser(shape)(fields ?? noFields);

  return checked.isValid
    ? null
    : reportCallRefusals.mismatch
        .replace('{faults}', () => `${checked.errors}.`)
        .replace('{schema}', () => JSON.stringify(shape));
}

interface ReportRequest {
  readonly taskID: string;
  readonly stepRunID: string | null;
  readonly summary: string;
  readonly fields: JSONObject | undefined;
}

// One write transaction refuses a step whose lease expired, refuses a second request in the task
// run with the first reportID, and otherwise writes the request. Of 2 calls in one turn, only the
// first writes.
function writeReportRequest(
  context: Pick<TasksContext, 'clock' | 'definitions' | 'log'>,
  request: ReportRequest,
): Promise<ToolOutcome> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<ToolOutcome> => {
    const step = request.stepRunID === null ? null : parseStepRunID(request.stepRunID);

    const hop =
      step === null ? null : await readLeasedStepHop(tx, request.taskID, step, context.clock.now());

    if (step === null || hop === null) {
      return { status: 'error', message: reportCallRefusals.staleStep };
    }

    const run = await readOpenRun(tx, request.taskID);

    if (run === null) {
      return { status: 'error', message: reportCallRefusals.noRun };
    }

    if (run.reportID !== null) {
      return {
        status: 'error',
        message: reportCallRefusals.second.replace('{reportID}', run.reportID),
      };
    }

    const reportID = createShortID();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: taskRunReportRequestedCodec.kind,
        definitions: context.definitions(),
        thread: request.taskID,
        payload: taskRunReportRequestedCodec.encode({
          taskID: request.taskID,
          runID: run.runID,
          stepKey: step.stepKey,
          reportID,
        }),
        erasable: {
          summary: request.summary,
          ...(request.fields === undefined ? {} : { fields: request.fields }),
        },
      },
    ]);

    return { status: 'ok', result: { reportID } };
  });
}
