import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { VersionList, VersionRow } from '../../system/design/version-layout/version-list.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { collectHistoryEntries } from './collect-history-entries.ts';
import type { MemoryItem, MemoryStateChange } from './types.ts';

export interface MemoryHistoryProps {
  readonly item: MemoryItem;
  readonly version: number;
  readonly onVersion: (version: number) => void;
}

export function MemoryHistory(props: MemoryHistoryProps): ReactNode {
  const entries = collectHistoryEntries(props.item);
  const actors = useActors();

  return (
    <VersionList>
      {entries.map((entry, index) =>
        match(entry)
          .with({ kind: 'removed' }, (removed) => (
            <VersionRow
              key={`removed-${removed.version}`}
              title={`Version ${removed.version} was removed.`}
            />
          ))
          .with({ kind: 'version' }, (record) => {
            const version = record.version;

            return (
              <VersionRow
                key={`version-${version.version}`}
                title={
                  <button
                    type="button"
                    aria-current={props.version === version.version ? 'true' : undefined}
                    onClick={() => {
                      props.onVersion(version.version);
                    }}
                  >
                    Version {version.version}
                  </button>
                }
                selected={props.version === version.version}
                when={<ShownTime atMs={version.atMs} />}
              >
                {formatActor(version.actorID, actors.youID, actors.labels)}
              </VersionRow>
            );
          })
          .with({ kind: 'state-change' }, (changed) => (
            <StateChangeEntry key={`state-${entries.length - index}`} change={changed.change} />
          ))
          .exhaustive(),
      )}
    </VersionList>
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

  return <VersionRow title={what} when={<ShownTime atMs={change.atMs} />} />;
}
