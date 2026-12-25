import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownVersion } from './collect-shown-turns.ts';

export interface ShownMemoriesProps {
  readonly versions: readonly ShownVersion[];
}

// The most versions one read takes.
const MAX_VERSIONS = 100;
const quiet = css({ color: 'textMuted', fontSize: 'sm' });

// One line under a turn that says how many memories nixie had before it, and opens to their words as
// they were then.
export function ShownMemories(props: ShownMemoriesProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const count = props.versions.length;
  const label = `Had ${String(count)} ${count === 1 ? 'memory' : 'memories'} in view`;

  return (
    <li aria-label={label} className={quiet}>
      <span>{label}</span>
      {' · '}
      <button
        aria-expanded={isOpen}
        className={pageStyles.link}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {isOpen ? 'Hide memories' : 'View memories'}
      </button>
      {isOpen ? <ShownWords versions={props.versions.slice(0, MAX_VERSIONS)} /> : null}
      {isOpen && count > MAX_VERSIONS ? <p>These are the first {MAX_VERSIONS}.</p> : null}
    </li>
  );
}

const entries = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });
const words = css({ color: 'text', whiteSpace: 'pre-wrap' });
const shortID = css({ fontVariantNumeric: 'tabular-nums' });

function ShownWords(props: ShownMemoriesProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'memory.read-versions', { versions: props.versions }),
  );

  if (read.isPending) {
    return <p>Loading the memories…</p>;
  }

  if (read.isError) {
    return <p role="alert">The memories did not load. {describeRequestError(read.error)}</p>;
  }

  return (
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
  );
}

function pickFirstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
