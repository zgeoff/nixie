import { renderFenced } from '@heynixie/wire/text';

// Outside text reaches the model inside one fence, the first time and each time a log read reopens
// it, so a result keeps its marking wherever the model reads it.
export function renderOutsideText(text: string, mint: () => string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text,
    fence: mint(),
  });
}
