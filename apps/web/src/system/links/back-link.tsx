import { Icon } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

interface BackLinkProps {
  readonly to: string;
  readonly label: string;
  readonly search?: true | object;
}

const back = css({
  display: 'inline-flex',
  alignSelf: 'flex-start',
  alignItems: 'center',
  gap: '8px',
  minHeight: '44px',
  maxWidth: 'full',
  borderRadius: 'round',
  color: 'text',
  textStyle: 'menuPlace',
  paddingInlineEnd: '3',
  _hoverable: {
    _hover: { color: 'link', '& > span:first-child': { transform: 'translateX(-2px)' } },
  },
  _active: { '& > span:first-child': { transform: 'translateY(2px)', boxShadow: 'none' } },
});

const arrow = css({
  display: 'grid',
  placeItems: 'center',
  width: '34px',
  height: '32px',
  flexShrink: '0',
  borderRadius: 'round',
  backgroundColor: 'bg.raised',
  borderWidth: '1.5px',
  borderColor: 'border.press',
  color: 'text',
  boxShadow: '0 3px 0 {colors.lip.plain}, inset 0 -2px 0 {colors.lip.plain}',
  transition: 'transform 150ms ease-out',
});

export function BackLink(props: BackLinkProps): ReactNode {
  const { label, ...link } = props;

  return (
    <Link {...link} className={back}>
      <span className={arrow}>
        <Icon name="back" size="20" />
      </span>
      <span>{label}</span>
    </Link>
  );
}
