import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { collectHistoryEntries } from './collect-history-entries.ts';
import { MemorySources } from './memory-sources.tsx';
import { MemoryWriter } from './memory-writer.tsx';
import type { MemoryItem, MemoryStateChange, MemoryVersion } from './types.ts';

export interface MemoryHistoryProps {
  readonly item: MemoryItem;
}

export function MemoryHistory(props: MemoryHistoryProps): ReactNode {
  const entries = collectHistoryEntries(props.item);

  return (
    <Disclosure label="History">
      <ol className={pageStyles.list}>
        {entries.map((entry, index) => (
          <li className={pageStyles.row} key={entries.length - index}>
            {match(entry)
              .with({ kind: 'removed' }, (removed) => (
                <span className={pageStyles.muted}>Version {removed.version} was removed.</span>
              ))
              .with({ kind: 'version' }, (written) => (
                <VersionEntry before={written.before} version={written.version} />
              ))
              .with({ kind: 'state-change' }, (changed) => (
                <StateChangeEntry change={changed.change} />
              ))
              .exhaustive()}
          </li>
        ))}
      </ol>
    </Disclosure>
  );
}

interface VersionEntryProps {
  readonly version: MemoryVersion;
  readonly before: MemoryVersion | null;
}

const words = css({ whiteSpace: 'pre-wrap' });

function VersionEntry(props: VersionEntryProps): ReactNode {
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
          <WordDiff after={version.text} before={before?.text ?? version.text} />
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

interface StateChangeEntryProps {
  readonly change: MemoryStateChange;
}

function StateChangeEntry(props: StateChangeEntryProps): ReactNode {
  const change = props.change;
  const actors = useActors();
  const actor = formatActor(change.actorID, actors.youID, actors.labels);

  const what = match(change.kind)
    .with('retired', () => `Retired by ${actor}`)
    .with('restored', () => `Restored by ${actor}`)
    .with('lapsed', () => 'Retired by its end time')
    .exhaustive();

  return (
    <span className={pageStyles.muted}>
      {what} · <ShownTime atMs={change.atMs} />
    </span>
  );
}
