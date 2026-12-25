import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatSkillPlace } from './format-skill-place.ts';
import { formatVersion } from './format-version.ts';
import { SkillControls } from './skill-controls.tsx';
import { SkillEditor } from './skill-editor.tsx';
import { SkillHistory } from './skill-history.tsx';
import { SkillSwitch } from './skill-switch.tsx';
import type { OpenedSkill } from './types.ts';

export interface SkillPageProps {
  readonly skillID: string;
}

// One skill: its files, its switch, what you can do with it, and its history.
export function SkillPage(props: SkillPageProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const opened = useQuery({
    ...buildOperationQuery(nixie, 'skills.open', { skillID: props.skillID }),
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
            : `The skill did not load. ${describeRequestError(opened.error)}`}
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

interface SkillViewProps {
  readonly skill: OpenedSkill;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

function SkillView(props: SkillViewProps): ReactNode {
  const skill = props.skill;

  return (
    <article aria-label={skill.name} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{skill.name}</h1>
      <p>{skill.description}</p>
      <p className={pageStyles.muted}>
        {formatSkillPlace(skill)} · version {formatVersion(skill.version)}
      </p>
      {skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
      <SkillControls onForgotten={props.onForgotten} skill={skill} />
      <SkillEditor skill={skill} />
      <SkillHistory skill={skill} />
    </article>
  );
}
