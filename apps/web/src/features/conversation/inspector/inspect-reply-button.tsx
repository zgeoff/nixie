import type { ReactNode } from 'react';
import { use } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { InspectionContext } from './inspection-context.ts';

interface InspectReplyButtonProps {
  readonly messageID: string;
}

export function InspectReplyButton(props: InspectReplyButtonProps): ReactNode {
  const messageID = props.messageID;
  const inspection = use(InspectionContext);

  return inspection?.isOn === true ? (
    <button
      aria-pressed={inspection.selectedMessageID === messageID}
      className={pageStyles.button}
      onClick={() => {
        inspection.selectReply(messageID);
      }}
      type="button"
    >
      Inspect model input
    </button>
  ) : null;
}
