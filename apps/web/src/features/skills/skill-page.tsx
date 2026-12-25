import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatSkillPlace } from './format-skill-place.ts';
import { formatVersion } from './format-version.ts';
import { readRefusalKind } from './read-refusal-kind.ts';
import { SkillControls } from './skill-controls.tsx';
import { SkillEditor } from './skill-editor.tsx';
import { SkillHistory } from './skill-history.tsx';
import { SkillSwitch } from './skill-switch.tsx';
import type { OpenedSkill } from './types.ts';

export interface SkillPageProps {
  // its ID, or the name of one that comes with nixie, such as screens:widgets
  readonly skillID: string;
}

// One skill: its files, its switch, what you can do with it, and its history.
export function SkillPage(props: SkillPageProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const opened = useQuery({
    ...buildOperationQuery(nixie, 'skills.open', pickInput(props.skillID)),
    enabled: forgotten === null,
  });

  // The query keeps the last answer it had, so a skill forgotten elsewhere would stay on the page.
  const isGone = readRefusalKind(opened.error) === 'not-found';

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        <p role="status">
          The skill is forgotten.
          {forgotten.mayLeaveQuotes ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}` : null}
        </p>
        <Link className={pageStyles.link} to="/skills">
          Back to the skills
        </Link>
      </main>
    );
  }

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/skills">
        Skills
      </Link>
      {opened.isPending ? <p className={pageStyles.muted}>Loading the skill…</p> : null}
      {opened.isError ? (
        <p role="alert">
          {isGone
            ? 'No skill has this ID. It may be forgotten.'
            : `The skill did not load. ${describeCallError(opened.error)}`}
        </p>
      ) : null}
      {opened.data === undefined || isGone ? null : (
        <SkillView
          onForgotten={(mayLeaveQuotes) => {
            setForgotten({ mayLeaveQuotes });
          }}
          skill={opened.data}
        />
      )}
    </main>
  );
}

// No ID has a colon, and the name of each skill that comes with nixie has one.
function pickInput(skillID: string): { skillID: string } | { name: string } {
  return skillID.includes(':') ? { name: skillID } : { skillID };
}

interface SkillViewProps {
  readonly skill: OpenedSkill;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

function SkillView(props: SkillViewProps): ReactNode {
  const skill = props.skill;
  const skillID = skill.skillID;
  const written = skillID === null ? null : { ...skill, skillID };

  return (
    <article aria-label={skill.name} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{skill.name}</h1>
      <p>{skill.description}</p>
      <p className={pageStyles.muted}>
        {formatSkillPlace(skill)} · version {formatVersion(skill.version)}
      </p>
      {skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
      {written === null ? null : (
        <>
          <SkillControls onForgotten={props.onForgotten} skill={written} />
          <SkillEditor skill={written} />
        </>
      )}
      {written === null || skill.state !== 'in-force' ? <SkillFiles skill={skill} /> : null}
      {written === null ? null : <SkillHistory skill={written} />}
    </article>
  );
}

interface SkillFilesProps {
  readonly skill: OpenedSkill;
}

const fileText = css({ fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

function SkillFiles(props: SkillFilesProps): ReactNode {
  const skill = props.skill;

  return (
    <section aria-label="Files" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Files</h2>
      <p className={pageStyles.muted}>
        {match(skill.state)
          .with(
            'in-force',
            () => 'This skill comes with nixie, so you can read it and not edit it.',
          )
          .with('retired', () => 'Bring the skill back to edit it.')
          .with(
            'stood-in-for',
            () => "To edit this skill, retire the assistant's skill of this name first.",
          )
          .exhaustive()}
      </p>
      <ul aria-label="Files" className={pageStyles.list}>
        {skill.contents.map((file) => (
          <li aria-label={file.path} key={file.path}>
            <p>{file.path}</p>
            <pre className={fileText}>{file.text}</pre>
          </li>
        ))}
      </ul>
    </section>
  );
}
