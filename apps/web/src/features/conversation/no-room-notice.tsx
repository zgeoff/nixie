import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface NoRoomNoticeProps {
  // The action of the last call, when it was refused.
  readonly refusedActionID: string | null;
}

const notice = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

// Says that a paid tool stopped at its allowance, in the words that the assistant read, until a later
// call ends some other way.
export function NoRoomNotice(props: NoRoomNoticeProps): ReactNode {
  const nixie = useNixieClient();
  const actionID = props.refusedActionID;

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: actionID ?? '' }),
    enabled: actionID !== null,
  });

  const result = actionID === null ? null : read.data?.result;

  return result?.kind === 'refused' &&
    pickField(result.refusal, 'kind') === 'no-room' &&
    result.sentence !== undefined ? (
    <p className={notice} role="status">
      {result.sentence}
    </p>
  ) : null;
}
