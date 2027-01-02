import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { parse } from 'sugar-high/core';
import { lang, languages } from 'sugar-high/lang';

interface SourceCodeProps {
  readonly text: string;
  readonly language: string;
}

const colour = css({
  '& [data-token=keyword]': { color: 'syntax.keyword', fontWeight: 'semibold' },
  '& [data-token=string]': { color: 'syntax.string' },
  '& [data-token=property], & [data-token=entity]': { color: 'syntax.property' },
  '& [data-token=class]': { color: 'syntax.literal' },
  '& [data-token=comment]': { color: 'syntax.comment', fontStyle: 'italic' },
});

// Render tokens as text nodes. Nothing in the message can supply markup or styles.
export function SourceCode(props: SourceCodeProps): ReactNode {
  return <code className={colour}>{renderTokens(props.text, props.language)}</code>;
}

function renderTokens(text: string, language: string): ReactNode {
  const name = lang(language);
  const config = languages.find((item) => item.id === name)?.config;

  if (config === undefined || name === 'plaintext') {
    return text;
  }

  try {
    const parsed = parse(text, config);
    const parts: ReactNode[] = [];
    let offset = 0;

    for (const line of parsed.lines) {
      if (line.index > 0) {
        const separator = text.startsWith('\r\n', offset) ? '\r\n' : '\n';

        if (!text.startsWith(separator, offset)) {
          return text;
        }

        parts.push(separator);

        offset += separator.length;
      }

      for (const token of line.tokens) {
        if (!text.startsWith(token.value, offset)) {
          return text;
        }

        const plain =
          token.type === 'space' || token.type === 'identifier' || token.type === 'sign';

        const piece = plain ? (
          token.value
        ) : (
          <span key={offset} data-token={token.type}>
            {token.value}
          </span>
        );

        parts.push(piece);

        offset += token.value.length;
      }
    }

    return offset === text.length ? parts : text;
  } catch {
    // A partial reply may end in the middle of a token.
    return text;
  }
}
