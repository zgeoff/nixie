import type { InputOf } from '@heynixie/contract';
import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownVersion } from './collect-shown-turns.ts';

export interface ShownMemoriesProps {
  readonly threadID: string;
  readonly versions: readonly ShownVersion[];

  // When the turn ended, which picks the score each memory had then. null while it still works.
  readonly untilMs: number | null;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

// One line under a turn that says how many memories nixie had before it, and opens to their words as
// they were then, each with how well it matched.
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
      {isOpen ? (
        <ShownWords threadID={props.threadID} untilMs={props.untilMs} versions={props.versions} />
      ) : null}
    </li>
  );
}

const entries = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });
const words = css({ color: 'text', whiteSpace: 'pre-wrap' });
const shortID = css({ fontVariantNumeric: 'tabular-nums' });

function ShownWords(props: ShownMemoriesProps): ReactNode {
  const nixie = useNixieClient();

  // Read once, so that the query stays the same while the turn works.
  const [openedAtMs] = useState(() => nixie.now());

  const read = useQueries({
    queries: collectBatches(props.versions).map((versions) =>
      buildWordsQuery(nixie, {
        threadID: props.threadID,
        untilMs: props.untilMs ?? openedAtMs,
        versions,
      }),
    ),
    combine: (batches) => ({
      isPending: batches.some((batch) => batch.isPending),
      failed: batches.find((batch) => batch.isError),
      versions: batches.flatMap((batch) => batch.data?.versions ?? []),
    }),
  });

  if (read.failed !== undefined) {
    return <p role="alert">The memories did not load. {describeRequestError(read.failed.error)}</p>;
  }

  if (read.isPending) {
    return <p>Loading the memories…</p>;
  }

  return (
    <ul aria-label="Memories in view" className={entries}>
      {read.versions.map((shown) => (
        <li aria-label={shown.shortID} key={`${shown.itemID}@${String(shown.version)}`}>
          {shown.text === null ? (
            <p>
              <span className={shortID}>{shown.shortID}</span> Forgotten
            </p>
          ) : (
            <details>
              <summary>
                <span className={shortID}>
                  {shown.shortID} · {formatScore(shown.score)}
                </span>{' '}
                {pickFirstLine(shown.text)}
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

// The most versions one read takes.
const MAX_VERSIONS = 100;

// The versions in order, in lists that one read each can take.
function collectBatches(versions: readonly ShownVersion[]): readonly ShownVersion[][] {
  return Array.from({ length: Math.ceil(versions.length / MAX_VERSIONS) }, (_, index) =>
    versions.slice(index * MAX_VERSIONS, (index + 1) * MAX_VERSIONS),
  );
}

// The page keeps no words once the list closes, so what you forget meanwhile never shows again.
function buildWordsQuery(nixie: NixieClient, input: InputOf<'memory.read-versions'>) {
  return { ...buildOperationQuery(nixie, 'memory.read-versions', input), gcTime: 0 };
}

// A memory that no search by words brought has no score.
function formatScore(score: number | null): string {
  return score === null ? '–' : score.toFixed(2);
}

function pickFirstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
