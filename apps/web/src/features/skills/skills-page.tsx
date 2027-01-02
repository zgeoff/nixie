import {
  Disclosure,
  Empty,
  List,
  Loading,
  Page,
  PageHeader,
  Row,
  SearchField,
  SearchToolbar,
  TickRow,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddSkill } from './add-skill.tsx';
import { formatSkillFacts } from './format-skill-facts.ts';
import { SkillSwitch } from './skill-switch.tsx';

export function SkillsPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const listed = useQuery(buildOperationQuery(nixie, 'skills.list', {}));
  const skills = listed.data?.skills ?? [];

  const shown = new Set(
    skills.filter(
      (skill) =>
        (isAll || skill.state !== 'retired') &&
        [skill.name, skill.description, ...skill.coveredTools].some((text) =>
          text.toLowerCase().includes(needle),
        ),
    ),
  );

  return (
    <Page>
      <PageHeader actions={<AddSkill skills={listed.data?.skills} />} title="Skills" />
      <SearchToolbar
        isSticky
        search={
          <SearchField
            words={query}
            onSearch={setQuery}
            label="Find a skill"
            placeholder="Search names, descriptions or tools"
          />
        }
      >
        <TickRow isTicked={isAll} label="Show retired skills" onTick={setAll} />
      </SearchToolbar>
      {listed.isPending ? <Loading>Loading the skills…</Loading> : null}
      <ReadProblem read={listed}>The skills did not load.</ReadProblem>
      {listed.data !== undefined && shown.size === 0 ? (
        <Empty isSearch>
          {needle === ''
            ? 'No active skills. Add one or show retired skills.'
            : 'No skills match your search.'}
        </Empty>
      ) : null}
      <List aria-label="Skills">
        {skills.map((skill) => (
          <Row
            end={skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
            facts={
              <>
                <p>{skill.description}</p>
                <p>{formatSkillFacts(skill)}</p>
              </>
            }
            hidden={!shown.has(skill)}
            key={skill.skillID ?? skill.name}
            linkArea="row"
            title={
              <Link params={{ skillID: skill.skillID ?? skill.name }} to="/skills/$skillID">
                {skill.name}
              </Link>
            }
          >
            {skill.coveredTools.length === 0 ? null : (
              <Disclosure label={`Tools (${skill.coveredTools.length})`}>
                {skill.coveredTools.join(', ')}
              </Disclosure>
            )}
          </Row>
        ))}
      </List>
    </Page>
  );
}
