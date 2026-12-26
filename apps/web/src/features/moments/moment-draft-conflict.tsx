import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface MomentDraftConflictProps {
  readonly onTakeLatest: () => void;
  readonly onKeepDraft: () => void;
}

export function MomentDraftConflict(props: MomentDraftConflictProps): ReactNode {
  return (
    <div aria-label="The moment changed" className={pageStyles.confirmation} role="group">
      <span>
        This moment changed after you started. Take the latest version, or keep your draft and save
        it over the change.
      </span>
      <button onClick={props.onTakeLatest} type="button">
        Take the latest
      </button>
      <button onClick={props.onKeepDraft} type="button">
        Keep my draft
      </button>
    </div>
  );
}
