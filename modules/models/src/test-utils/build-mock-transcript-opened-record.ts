import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import type { InputMessage, ToolDeclaration } from '@heynixie/wire/loop';
import { modelTranscriptOpenedCodec } from '../transcript/model-transcript-opened-codec';

interface TranscriptOpenedOverrides {
  readonly sequence?: number;
  readonly recordedAt?: Date;
  readonly reason?:
    | 'first'
    | 'compaction'
    | 'forget'
    | 'age'
    | 'definitions'
    | 'profile'
    | 'overflow';
  readonly cacheKey?: string;
  readonly system?: string;
  readonly tools?: ToolDeclaration[];
  readonly messages?: InputMessage[];
}

export function buildMockTranscriptOpenedRecord(
  overrides: TranscriptOpenedOverrides = {},
): LogRecord {
  return buildMockLogRecord({
    sequence: overrides.sequence ?? 1,
    ...(overrides.recordedAt === undefined ? {} : { recordedAt: overrides.recordedAt }),
    kind: 'model.transcript_opened',
    thread: 'conversation',
    payload: modelTranscriptOpenedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      reason: overrides.reason ?? 'first',
      summary: null,
      cacheKey: overrides.cacheKey ?? '00000000-0000-4000-8000-000000000001',
      systemHash: 'ab'.repeat(32),
      toolsHash: 'cd'.repeat(32),
    }),
    erasable: {
      status: 'readable',
      fields: {
        system: overrides.system ?? 'You keep the garden log.',
        tools: overrides.tools ?? [
          { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
        ],
        messages: overrides.messages ?? [
          { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        ],
      },
    },
  });
}
