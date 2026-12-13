import type { LogRecord } from '@heynixie/log/records';
import { modelInputAddedCodec, toolFieldsSchema } from '@heynixie/models';
import type { SkillSighting } from '@heynixie/tools/definition';

const shownFields = toolFieldsSchema.pick({ skillsShown: true });

export function collectSkillsSeen(
  transcript: readonly LogRecord[],
  beforeSequence: number,
): readonly SkillSighting[] {
  return transcript.flatMap((record) => {
    if (
      record.sequence >= beforeSequence ||
      record.kind !== modelInputAddedCodec.kind ||
      record.erasable.status !== 'readable' ||
      !('skillsShown' in record.erasable.fields) ||
      modelInputAddedCodec.decode(record.payload).source !== 'tool'
    ) {
      return [];
    }

    return shownFields.parse(record.erasable.fields).skillsShown ?? [];
  });
}
