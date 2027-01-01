import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { FileChanges } from './file-changes.tsx';
import { SkillFilesList } from './skill-files-list.tsx';
import type { SkillChange, WrittenSkill } from './types.ts';

export interface SkillHistoryProps {
  // the newest version of the skill
  readonly skill: WrittenSkill;
}

// Every change of the skill, newest first. Each version opens to its changed words and its files.
export function SkillHistory(props: SkillHistoryProps): ReactNode {
  const actors = useActors();

  return (
    <section
      aria-label="History"
      className={css({ paddingTop: '4', borderTopWidth: '1px', borderColor: 'border.hairline' })}
    >
      <h2 className={pageStyles.subheading}>History</h2>
      {props.skill.history.length === 0 ? (
        <p className={pageStyles.muted}>No changes yet.</p>
      ) : null}
      <ol className={pageStyles.list}>
        {props.skill.history.map((change) => (
          <HistoryEntry
            change={change}
            key={change.changeID}
            skillID={props.skill.skillID}
            who={formatActor(change.actorID, actors.youID, actors.labels)}
          />
        ))}
      </ol>
    </section>
  );
}

interface HistoryEntryProps {
  readonly skillID: string;
  readonly change: SkillChange;
  readonly who: string;
}

function HistoryEntry(props: HistoryEntryProps): ReactNode {
  const change = props.change;
  const [isOpen, setOpen] = useState(false);
  const hasFiles = change.kind === 'write' || change.kind === 'edit';

  const what = match(change.kind)
    .with('write', 'edit', () => `Version ${String(change.version)}`)
    .with('retire', () => 'Retired')
    .with('restore', () => 'Brought back')
    .exhaustive();

  return (
    <li aria-label={what} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <div className={css({ display: 'grid', gap: '1', flex: '1 1 10rem' })}>
          <strong>{what}</strong>
          <span className={pageStyles.muted}>
            {props.who} · <ShownTime atMs={change.atMs} />
          </span>
        </div>
        {hasFiles ? (
          <div className={pageStyles.actions}>
            <Pressable
              aria-expanded={isOpen}
              kind="plain"
              size="small"
              label={isOpen ? 'Hide' : 'View'}
              onClick={() => {
                setOpen(!isOpen);
              }}
              type="button"
            />
          </div>
        ) : null}
      </div>
      {isOpen ? <VersionView skillID={props.skillID} version={change.version} /> : null}
    </li>
  );
}

interface VersionViewProps {
  readonly skillID: string;
  readonly version: number;
}

function VersionView(props: VersionViewProps): ReactNode {
  const opened = useVisitRead({
    operation: 'skills.open',
    input: { skillID: props.skillID, version: props.version },
    isEnabled: true,
  });

  const isFirst = props.version === 1;

  const previous = useVisitRead({
    operation: 'skills.open',
    input: { skillID: props.skillID, version: props.version - 1 },
    isEnabled: !isFirst,
  });

  if (opened.data === null) {
    return <p role="alert">This version is gone, so it can't be shown.</p>;
  }

  if (opened.isError) {
    return (
      <p role="alert">
        The version did not load. {describeRequestError(opened.error)}{' '}
        <Pressable
          size="small"
          kind="plain"
          label="Try again"
          onClick={() => {
            void opened.refetch();
          }}
        />
      </p>
    );
  }

  if (opened.data === undefined) {
    return <p className={pageStyles.muted}>Loading the version…</p>;
  }

  const skill = opened.data;
  const before = isFirst ? [] : previous.data?.contents;

  return (
    <div className={pageStyles.stack}>
      {before === undefined || (!isFirst && previous.isError) ? (
        <MissingVersion
          error={previous.error}
          isGone={previous.data === null}
          retry={() => {
            void previous.refetch();
          }}
        />
      ) : (
        <FileChanges after={skill.contents} before={before} label="Changed words" />
      )}
      <Disclosure label="All its files">
        <SkillFilesList files={skill.contents} label="All its files" />
      </Disclosure>
    </div>
  );
}

interface MissingVersionProps {
  // whether nixie no longer has the version before
  readonly isGone: boolean;
  readonly retry: () => void;

  // why the version before did not load, or null while it loads
  readonly error: unknown;
}

function MissingVersion(props: MissingVersionProps): ReactNode {
  if (props.isGone) {
    return <p>What came before it was forgotten, so its changes can't be shown.</p>;
  }

  return props.error === null ? (
    <p className={pageStyles.muted}>Loading the version before…</p>
  ) : (
    <p role="alert">
      The version before did not load. {describeRequestError(props.error)}{' '}
      <Pressable label="Try again" kind="plain" size="small" onClick={props.retry} />
    </p>
  );
}
