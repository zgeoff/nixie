import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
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
    <section aria-label="History">
      <h2 className={pageStyles.subheading}>History</h2>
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
      <span className={pageStyles.muted}>
        {what} by {props.who} · <ShownTime atMs={change.atMs} />
      </span>
      {hasFiles ? (
        <div className={pageStyles.actions}>
          <button
            aria-expanded={isOpen}
            className={pageStyles.button}
            onClick={() => {
              setOpen(!isOpen);
            }}
            type="button"
          >
            {isOpen ? 'Hide' : 'View'}
          </button>
        </div>
      ) : null}
      {isOpen ? <VersionView skillID={props.skillID} version={change.version} /> : null}
    </li>
  );
}

interface VersionViewProps {
  readonly skillID: string;
  readonly version: number;
}

function VersionView(props: VersionViewProps): ReactNode {
  const nixie = useNixieClient();
  const [isAgainstYours, setAgainstYours] = useState(false);

  const opened = useQuery(
    buildOperationQuery(nixie, 'skills.open', { skillID: props.skillID, version: props.version }),
  );

  const isFirst = props.version === 1;

  const previous = useQuery({
    ...buildOperationQuery(nixie, 'skills.open', {
      skillID: props.skillID,
      version: props.version - 1,
    }),
    enabled: !isFirst,
  });

  if (opened.data === undefined) {
    return opened.isError ? (
      <p role="alert">The version did not load. {describeRequestError(opened.error)}</p>
    ) : (
      <p className={pageStyles.muted}>Loading the version…</p>
    );
  }

  const skill = opened.data;
  const older = isFirst ? [] : previous.data?.contents;
  const before = (isAgainstYours ? skill.yours : null) ?? older;

  return (
    <div className={pageStyles.stack}>
      {skill.yours === null ? null : (
        <label className={pageStyles.check}>
          <input
            checked={isAgainstYours}
            onChange={(event) => {
              setAgainstYours(event.target.checked);
            }}
            type="checkbox"
          />
          Compare with your skill
        </label>
      )}
      {before === undefined ? (
        <MissingVersion error={previous.error} />
      ) : (
        <FileChanges after={skill.contents} before={before} label="Changed words" />
      )}
      <details>
        <summary>All its files</summary>
        <SkillFilesList files={skill.contents} label="All its files" />
      </details>
    </div>
  );
}

interface MissingVersionProps {
  // why the version before did not load, or null while it loads
  readonly error: unknown;
}

function MissingVersion(props: MissingVersionProps): ReactNode {
  if (props.error === null) {
    return <p className={pageStyles.muted}>Loading the version before…</p>;
  }

  return readRefusalKind(props.error) === 'not-found' ? (
    <p>What came before it was forgotten, so its changes can't be shown.</p>
  ) : (
    <p role="alert">The version before did not load. {describeRequestError(props.error)}</p>
  );
}
