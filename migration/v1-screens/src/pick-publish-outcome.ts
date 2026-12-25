import type { ConversionItem, ConversionResult } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';

export interface PublishOutcome {
  readonly list: 'applied' | 'pending' | 'unrepresentable';
  readonly item: ConversionItem;
}

// Where the publish of one widget goes in the import's report. The reason of a refusal can quote the
// widget, whose words v1 sealed, so the report says only that nixie refused.
export function pickPublishOutcome(widgetID: string, result: ConversionResult): PublishOutcome {
  const what = `the widget ${widgetID}`;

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
      item: {
        what,
        detail: `it came in as a draft, because its publish was ${failed.kind}. Ask the assistant to publish it, and it says why.`,
      },
    }))
    .exhaustive();
}
