import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import type { MemorySource } from './types.ts';

export interface MemorySourcesProps {
  readonly sources: readonly MemorySource[];
}

const FILE_TYPE = 'files.file';
const quoted = css({ whiteSpace: 'pre-wrap' });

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
    <div>
      <p className={pageStyles.muted}>From</p>
      <ul aria-label="Sources" className={pageStyles.list}>
        {hidden === 0 ? null : <li className={pageStyles.muted}>a source that can't be opened</li>}
        {sources.map((shown, index) => (
          <li key={`${shown.source.type}/${shown.source.id}`}>
            {shown.isForgotten ? (
              <span className={pageStyles.muted}>a source that you forgot</span>
            ) : (
              <>
                <span>{names[index]}</span>
                {shown.words === null ? null : (
                  <span className={quoted}>{`: “${shown.words}”`}</span>
                )}
                {shown.source.type === FILE_TYPE && FileView !== undefined ? (
                  <FileView file={shown.source.id} />
                ) : null}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
