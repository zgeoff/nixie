import { expect, test } from 'bun:test';
import type { ModelRequestProps, WebModule } from '../../../system/modules/types.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import type { TranscriptRecord } from '../types.ts';
import { RecordLine } from './record-line.tsx';

function setupTest() {
  const shedModule: WebModule<string> = {
    name: 'shed',
    ModelRequest: (props: ModelRequestProps) => (
      <p>{`Kept ${props.requestID} of ${props.threadID} at ${props.atMs}`}</p>
    ),
  };

  return {
    open: (record: TranscriptRecord, threadID?: string) =>
      render(<RecordLine record={record} threadID={threadID} />, {
        nixie: buildStubNixie({}).nixie,
        modules: [shedModule],
      }),
  };
}

test('it offers what a module kept of a request beside its record', () => {
  const ctx = setupTest();

  const rendered = ctx.open(
    buildMockTranscriptRecord({
      kind: 'request-started',
      atMs: 100,
      detail: { requestID: 'request-1' },
    }),
    'orchard-inbox',
  );

  expect(rendered.getByText('Model record: request started')).toBeVisible();
  expect(rendered.getByText('Kept request-1 of orchard-inbox at 100')).toBeVisible();
});

test('it offers nothing beside the answer to a request', () => {
  const ctx = setupTest();

  const rendered = ctx.open(
    buildMockTranscriptRecord({ kind: 'message', detail: { requestID: 'request-1' } }),
  );

  expect(rendered.getByText('Model record: message')).toBeVisible();
  expect(rendered.queryByText(/^Kept/u)).not.toBeInTheDocument();
});
