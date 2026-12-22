// The comparison conversation, run through v2's standard distribution, and held up against what v1
// sent the model through the same script. `bun run comparison` runs this file.
import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { collectDifferences } from '../comparison/collect-differences.ts';
import { collectUnexpectedDifferences } from '../comparison/collect-unexpected-differences.ts';
import { parseExpectedDifferences } from '../comparison/parse-expected-differences.ts';
import { parseRecordedRequests } from '../recording/parse-recorded-requests.ts';
import { buildMaskedTranscript } from '../transcript/build-masked-transcript.ts';
import { buildUnprefixedTranscript } from '../transcript/build-unprefixed-transcript.ts';
import { maskCitedIDs } from '../transcript/mask-cited-ids.ts';
import { maskClockSeconds } from '../transcript/mask-clock-seconds.ts';
import { maskNixieVersion } from '../transcript/mask-nixie-version.ts';
import { maskRandomIDs } from '../transcript/mask-random-ids.ts';
import { maskShortIDs } from '../transcript/mask-short-ids.ts';
import { runV2Conversation } from './run-v2-conversation.ts';

test('it sends the model what v1 sent, apart from the differences the list expects', async () => {
  const v2 = await runV2Conversation();

  const recordedV1 = await readFile(
    new URL('../recording/v1-requests.json', import.meta.url),
    'utf8',
  );

  const expectedText = await readFile(
    new URL('../comparison/expected-differences.json', import.meta.url),
    'utf8',
  );

  const v1 = parseRecordedRequests(recordedV1);
  const expected = parseExpectedDifferences(expectedText);

  const differences = collectDifferences(
    buildMaskedTranscript(buildUnprefixedTranscript(v1), (text) =>
      maskNixieVersion(maskClockSeconds(text)),
    ),
    buildMaskedTranscript(maskCitedIDs(v2), (text) => {
      const steady = maskNixieVersion(maskClockSeconds(text));

      return maskShortIDs(maskRandomIDs(steady));
    }),
  );

  expect(
    collectUnexpectedDifferences({
      differences,
      expected: expected.differences,
      doneSteps: expected.doneSteps,
    }),
  ).toStrictEqual({ unlisted: [], unmatched: [], removedByDoneSteps: [] });
});
