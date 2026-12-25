import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import type { ShownItem } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface ShownMemoriesProps {
  readonly items: readonly ShownItem[];
}

// The most versions one read takes.
const MAX_VERSIONS = 100;
const entries = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });
const words = css({ color: 'text', whiteSpace: 'pre-wrap' });
const shortID = css({ fontVariantNumeric: 'tabular-nums' });

// The memories that a turn was shown, each with its words as they were then.
export function ShownMemories(props: ShownMemoriesProps): ReactNode {
  const nixie = useNixieClient();

  const versions = props.items
    .slice(0, MAX_VERSIONS)
    .map((item) => ({ itemID: item.id, version: item.version }));

  const read = useQuery(buildOperationQuery(nixie, 'memory.read-versions', { versions }));

  if (read.isPending) {
    return <p>Loading the memories…</p>;
  }

  if (read.isError) {
    return <p role="alert">The memories did not load. {describeCallError(read.error)}</p>;
  }

  return (
    <>
      <ul aria-label="Memories in view" className={entries}>
        {read.data.versions.map((shown) => (
          <li aria-label={shown.shortID} key={`${shown.itemID}@${String(shown.version)}`}>
            {shown.text === null ? (
              <p>
                <span className={shortID}>{shown.shortID}</span> Forgotten
              </p>
            ) : (
              <details>
                <summary>
                  <span className={shortID}>{shown.shortID}</span> {pickFirstLine(shown.text)}
                </summary>
                <p className={words}>{shown.text}</p>
                <Link className={pageStyles.link} search={{ item: shown.itemID }} to="/memory">
                  Open in memory
                </Link>
              </details>
            )}
          </li>
        ))}
      </ul>
      {props.items.length > MAX_VERSIONS ? <p>These are the first {MAX_VERSIONS}.</p> : null}
    </>
  );
}

function pickFirstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
