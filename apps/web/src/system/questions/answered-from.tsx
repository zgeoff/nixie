import type { ReactNode } from 'react';
import type { SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pickSubjectNamer } from '../subjects/pick-subject-namer.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import type { ClosedState } from './types.ts';

export interface AnsweredFromProps {
  readonly state: ClosedState;
}

// Names what a closed question was answered in, such as another browser. Says nothing for a question
// that nobody answered, or one answered in something no page names.
export function AnsweredFrom(props: AnsweredFromProps): ReactNode {
  const modules = useWebModules();
  const from = props.state.kind === 'answered' ? props.state.answeredFrom : null;

  return from === null || pickSubjectNamer(modules, from) === null ? null : (
    <NamedSource from={from} />
  );
}

interface NamedSourceProps {
  readonly from: SubjectRef;
}

function NamedSource(props: NamedSourceProps): ReactNode {
  return <> You answered it in {useSubjectNames([props.from]).join('')}.</>;
}
