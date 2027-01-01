import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useIsSeen } from '../../system/utils/use-is-seen.ts';

export interface OlderFilesProps {
  // whether the list reads anything now, which a load of the next page would cut off
  readonly isReading: boolean;
  readonly autoLoad: boolean;

  // why the last load of the next page failed, or null
  readonly error: Error | null;
  readonly onLoad: () => void;
}

// The end of the list. It loads the next page once it scrolls into view, and on a press. A load that
// failed waits for the press. Give each page its own, so each loads by itself once.
export function OlderFiles(props: OlderFilesProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const isSeen = useIsSeen(ref);
  const isDue = props.autoLoad && isSeen && !props.isReading && props.error === null;
  const onLoad = props.onLoad;

  useEffect(() => {
    if (isDue) {
      onLoad();
    }
  }, [isDue, onLoad]);

  return (
    <div className={pageStyles.stack} ref={ref}>
      {props.error === null ? null : (
        <p role="alert">The older files did not load. {describeRequestError(props.error)}</p>
      )}
      <Pressable
        disabled={props.isReading}
        kind="plain"
        label="Show older files"
        onClick={onLoad}
        size="medium"
      />
    </div>
  );
}
