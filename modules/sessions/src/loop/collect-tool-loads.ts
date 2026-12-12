import type { LogRecord } from '@heynixie/log/records';
import {
  modelInputAddedCodec,
  modelTranscriptOpenedCodec,
  toolFieldsSchema,
  transcriptOpenedFieldsSchema,
} from '@heynixie/models';
import { toSDKToolName } from '@heynixie/tools/names';
import type { StepToolSearch } from '@heynixie/tools/search';
import { toolSearchName } from '@heynixie/tools/search';

// The tools the transcript's opening holds and defers, and those a result before `beforeSequence`
// loaded, from the records alone, so a step after a kill reads the loads that the cut step stored.
// Null when the opening offers no search tool, or a forget removed its key.
export function collectToolLoads(
  transcript: readonly LogRecord[],
  beforeSequence: number,
): StepToolSearch | null {
  const opening = transcript.find((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined || opening.erasable.status !== 'readable') {
    return null;
  }

  const tools = transcriptOpenedFieldsSchema.parse(opening.erasable.fields).tools;

  if (!tools.some((tool) => tool.name === toSDKToolName(toolSearchName))) {
    return null;
  }

  const deferred = tools.filter((tool) => tool.isDeferred === true).map((tool) => tool.name);

  const loads = new Set(
    transcript
      .filter((record) => record.sequence < beforeSequence && isToolInput(record))
      .flatMap((record) =>
        record.erasable.status === 'readable'
          ? (toolFieldsSchema.parse(record.erasable.fields).messages[0].loads ?? [])
          : [],
      ),
  );

  return {
    listed: tools.map((tool) => tool.name),
    deferred,
    loaded: deferred.filter((name) => loads.has(name)),
  };
}

function isToolInput(record: LogRecord): boolean {
  return (
    record.kind === modelInputAddedCodec.kind &&
    modelInputAddedCodec.decode(record.payload).source === 'tool'
  );
}
