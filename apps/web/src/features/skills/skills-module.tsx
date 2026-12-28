import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { nameSkillSubject } from './name-skill-subject.ts';
import { SkillPage } from './skill-page.tsx';
import { SkillsPage } from './skills-page.tsx';
import { useSkillNotices } from './use-skill-notices.tsx';

export const skillsModule: WebModule<'skills'> = {
  name: 'skills',
  nav: [{ label: 'Skills', to: '/skills' }],
  needs: ['skills.list', 'skills.open'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/skills', component: SkillsPage }),
    createRoute({ getParentRoute: () => root, path: '/skills/$skillID', component: SkillRoute }),
  ],
  watches: [
    { eventKindPrefix: 'skills.', operations: ['skills.list', 'skills.open', 'skills.notices'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['skills.'],
      operations: ['skills.list', 'skills.open', 'skills.notices'],
    },
  ],
  subjects: { types: ['skills.skill'], name: nameSkillSubject },
  useTimelineNotes: useSkillNotices,
};

function SkillRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const skillID = params['skillID'];

  invariant(skillID !== undefined, 'the skill route names a skill');

  return <SkillPage key={skillID} skillID={skillID} />;
}
