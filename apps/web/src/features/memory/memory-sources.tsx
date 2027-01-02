import { List, Row, Section } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import type { MemorySource } from './types.ts';

export interface MemorySourcesProps {
  readonly sources: readonly MemorySource[];
}

const FILE_TYPE = 'files.file';

// What an item came from: the words of a message, a photo to look at, or the name of a record.
export function MemorySources(props: MemorySourcesProps): ReactNode {
  // one that this session may not open has a type and nothing else
  const sources = props.sources.flatMap((shown) =>
    shown.source === null ? [] : [{ ...shown, source: shown.source }],
  );

  const hidden = props.sources.length - sources.length;
  const names = useSubjectNames(sources.map((shown) => shown.source));
  const modules = useWebModules();
  const FileView = modules.find((module) => module.FileView !== undefined)?.FileView;

  if (props.sources.length === 0) {
    return null;
  }

  return (
    <Section level={3} size="label" title="From">
      <List aria-label="Sources" density="compact">
        {hidden === 0 ? null : <Row title="A source that can’t be opened" />}
        {sources.map((shown, index) => {
          const source = shown.source;
          const showsFile = !shown.isForgotten && source.type === FILE_TYPE;

          return (
            <Row
              facts={shown.isForgotten || shown.words === null ? null : `“${shown.words}”`}
              key={`${source.type}/${source.id}`}
              title={shown.isForgotten ? 'A source that you forgot' : names[index]}
            >
              {showsFile && FileView !== undefined ? <FileView file={source.id} /> : null}
            </Row>
          );
        })}
      </List>
    </Section>
  );
}
