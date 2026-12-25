import type { ConversionItem, ConversionResult } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import type { PlannedPublish } from './types.ts';

export interface PublishOutcome {
  readonly list: 'applied' | 'pending' | 'unrepresentable';
  readonly item: ConversionItem;
}

// Where the publish of one widget goes in the import's report.
export function pickPublishOutcome(
  publish: PlannedPublish,
  result: ConversionResult,
): PublishOutcome {
  const what = `the widget ${publish.name}`;

  return match(result)
    .returnType<PublishOutcome>()
    .with({ kind: 'done' }, () => ({
      list: 'applied',
      item: { what, detail: 'published, as it was in v1' },
    }))
    .with({ kind: 'asked' }, (asked) => ({
      list: 'pending',
      item: { what, detail: `waits for your answer to question ${asked.questionShortID}` },
    }))
    .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => ({
      list: 'unrepresentable',
      item: { what, detail: `it came in as a draft, not published: ${failed.detail}` },
    }))
    .exhaustive();
}
