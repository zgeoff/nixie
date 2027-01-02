import {
  Disclosure,
  Empty,
  List,
  Loading,
  Pressable,
  Row,
  Section,
  Stack,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { FileChanges } from './file-changes.tsx';
import { SkillFilesList } from './skill-files-list.tsx';
import type { SkillChange, WrittenSkill } from './types.ts';

interface SkillHistoryProps {
  // the newest version of the skill
  readonly skill: WrittenSkill;
}

// Every change of the skill, newest first. Each version opens to its changed words and its files.
export function SkillHistory(props: SkillHistoryProps): ReactNode {
  const actors = useActors();

  return (
    <Section title="History">
      {props.skill.history.length === 0 ? <Empty>No changes yet.</Empty> : null}
      <List density="compact">
        {props.skill.history.map((change) => (
          <HistoryEntry
            change={change}
            key={change.changeID}
            skillID={props.skill.skillID}
            who={formatActor(change.actorID, actors.youID, actors.labels)}
          />
        ))}
      </List>
    </Section>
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
    <Row
      aria-label={what}
      end={
        hasFiles ? (
          <Pressable
            aria-expanded={isOpen}
            kind="plain"
            label={isOpen ? 'Hide' : 'View'}
            onClick={() => {
              setOpen(!isOpen);
            }}
            size="small"
          />
        ) : null
      }
      facts={
        <>
          {props.who} · <ShownTime atMs={change.atMs} />
        </>
      }
      title={what}
    >
      {isOpen ? <VersionView skillID={props.skillID} version={change.version} /> : null}
    </Row>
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
    return <ReadProblem read={opened}>The version did not load.</ReadProblem>;
  }

  if (opened.data === undefined) {
    return <Loading>Loading the version…</Loading>;
  }

  const skill = opened.data;
  const before = isFirst ? [] : previous.data?.contents;
  const hasFailed = !isFirst && previous.isError;

  return (
    <Stack>
      {!isFirst && previous.isPending ? <Loading>Loading the version before…</Loading> : null}
      {previous.data === null ? (
        <p>What came before it was forgotten, so its changes can't be shown.</p>
      ) : (
        <ReadProblem read={previous}>The version before did not load.</ReadProblem>
      )}
      {before === undefined || hasFailed ? null : (
        <FileChanges after={skill.contents} before={before} label="Changed words" />
      )}
      <Disclosure label="All its files">
        <SkillFilesList files={skill.contents} label="All its files" />
      </Disclosure>
    </Stack>
  );
}
