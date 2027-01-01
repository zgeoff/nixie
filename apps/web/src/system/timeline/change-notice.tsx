import type { ComponentProps, ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { PictureBlock } from '../design/picture-block/picture-block.tsx';
import { TextAction } from '../design/text-action/text-action.tsx';

interface ChangeNoticeProps extends Pick<ComponentProps<'li'>, 'aria-label' | 'role'> {
  readonly summary: string;
  readonly tone: 'yellow' | 'sky';
  readonly children?: ReactNode;
}

const notice = css({
  color: 'text.muted',
  textStyle: 'reason',
  overflowWrap: 'anywhere',
  minWidth: '0',
});

const line = css({
  display: 'flex',
  alignItems: 'center',
  gap: '16px',
  paddingBlock: '3px',
});

const words = css({ display: 'flex', gap: '8px', minWidth: '0' });
const block = css({ flexShrink: '0', marginTop: '3px' });

const details = css({
  paddingInlineStart: '28px',
  paddingTop: '12px',
  '& a': {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: '44px',
    color: 'link',
    textStyle: 'listAction',
    _hoverable: { _hover: { textDecoration: 'underline', textUnderlineOffset: '4px' } },
  },
});

export function ChangeNotice(props: ChangeNoticeProps): ReactNode {
  const { children, summary, tone, ...item } = props;
  const summaryID = useId();
  const [isOpen, setOpen] = useState(false);

  return (
    <li {...item} className={notice}>
      <div className={line}>
        <span className={words} id={summaryID}>
          <svg aria-hidden="true" className={block} width="20" height="16" viewBox="0 0 20 16">
            <PictureBlock
              tone={tone}
              border={1.75}
              x={3}
              y={2}
              width={14}
              height={13}
              radius={4}
              dark={{ height: 11 }}
            />
            <PictureBlock tone="ground" x={0} y={14} width={20} height={2} radius={1} />
          </svg>
          <span>{summary}</span>
        </span>
        {children === undefined ? null : (
          <TextAction
            aria-describedby={summaryID}
            aria-expanded={isOpen}
            onClick={() => {
              setOpen(!isOpen);
            }}
            size="detail"
          >
            {isOpen ? 'Hide' : 'View'}
          </TextAction>
        )}
      </div>
      {isOpen ? <div className={details}>{children}</div> : null}
    </li>
  );
}
