import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { collectWordChanges } from './collect-word-changes.ts';
import { MemorySources } from './memory-sources.tsx';
import { MemoryWriter } from './memory-writer.tsx';
import type { MemoryItem, MemoryVersion } from './types.ts';

export interface MemoryHistoryProps {
  readonly item: MemoryItem;
}

export function MemoryHistory(props: MemoryHistoryProps): ReactNode {
  const history = props.item.history ?? [];

  return (
    <details>
      <summary className={css({ cursor: 'pointer', fontSize: 'sm' })}>History</summary>
      <ol className={pageStyles.list}>
        {history
          .map((version, index) => ({ version, before: history[index - 1] }))
          .toReversed()
          .map((entry) => (
            <li className={pageStyles.row} key={entry.version.version}>
              {entry.version.isRemoved ? (
                <span className={pageStyles.muted}>
                  Version {entry.version.version} was removed.
                </span>
              ) : (
                <HistoryEntry
                  before={entry.before?.isRemoved === false ? entry.before : null}
                  version={entry.version}
                />
              )}
            </li>
          ))}
      </ol>
    </details>
  );
}

interface HistoryEntryProps {
  readonly version: MemoryVersion;

  // the version it replaced, or null for the first that is left
  readonly before: MemoryVersion | null;
}

const words = css({ whiteSpace: 'pre-wrap' });

function HistoryEntry(props: HistoryEntryProps): ReactNode {
  const version = props.version;
  const before = props.before;
  const actors = useActors();

  return (
    <>
      <span className={pageStyles.muted}>
        Version {version.version} by {formatActor(version.actorID, actors.youID, actors.labels)} ·{' '}
        <ShownTime atMs={version.atMs} /> · <MemoryWriter written={version} />
      </span>
      <span className={words}>
        {version.text === null ? (
          'No words kept.'
        ) : (
          <ChangedWords after={version.text} before={before?.text ?? null} />
        )}
      </span>
      {before === null || version.topic === before.topic ? null : (
        <span className={pageStyles.muted}>
          Moved from {before.topic ?? 'no topic'} to {version.topic ?? 'no topic'}
        </span>
      )}
      {version.quote === undefined ? null : <q>{version.quote}</q>}
      <MemorySources sources={version.sources} />
    </>
  );
}

interface ChangedWordsProps {
  readonly before: string | null;
  readonly after: string;
}

// The text, with what the version took out struck through and what it put in underlined.
function ChangedWords(props: ChangedWordsProps): ReactNode {
  if (props.before === null) {
    return props.after;
  }

  return collectWordChanges(props.before, props.after).map((change, index) => {
    if (change.kind === 'same') {
      return <span key={index}>{change.text}</span>;
    }

    return change.kind === 'added' ? (
      <ins key={index}>{change.text}</ins>
    ) : (
      <del key={index}>{change.text}</del>
    );
  });
}
