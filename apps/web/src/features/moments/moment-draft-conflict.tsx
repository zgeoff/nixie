import { Inline, Notice, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';

export interface MomentDraftConflictProps {
  readonly onTakeLatest: () => void;
  readonly onKeepDraft: () => void;
}

export function MomentDraftConflict(props: MomentDraftConflictProps): ReactNode {
  return (
    <div aria-label="The moment changed" role="group">
      <Notice
        action={
          <Inline>
            <Pressable
              kind="plain"
              size="small"
              label="Take the latest"
              onClick={props.onTakeLatest}
            />
            <Pressable
              kind="plain"
              size="small"
              label="Keep my draft"
              onClick={props.onKeepDraft}
            />
          </Inline>
        }
        tone="pink"
      >
        <p role="status">
          This moment changed after you started. Take the latest version, or keep your draft and
          save it over the change.
        </p>
      </Notice>
    </div>
  );
}
