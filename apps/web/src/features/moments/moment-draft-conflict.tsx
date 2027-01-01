import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface MomentDraftConflictProps {
  readonly onTakeLatest: () => void;
  readonly onKeepDraft: () => void;
}

export function MomentDraftConflict(props: MomentDraftConflictProps): ReactNode {
  return (
    <div aria-label="The moment changed" className={pageStyles.actions} role="group">
      <span>
        This moment changed after you started. Take the latest version, or keep your draft and save
        it over the change.
      </span>
      <Pressable
        kind="plain"
        size="small"
        label="Take the latest"
        onClick={props.onTakeLatest}
        type="button"
      />
      <Pressable
        kind="sky"
        size="small"
        label="Keep my draft"
        onClick={props.onKeepDraft}
        type="button"
      />
    </div>
  );
}
