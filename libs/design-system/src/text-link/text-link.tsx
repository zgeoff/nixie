import type { ComponentProps } from 'react';
import { css } from '../styled-system/css';

export type TextLinkProps = Omit<ComponentProps<'a'>, 'className' | 'style'>;

const linkStyles = css({
  borderRadius: '4px',
  color: 'link',
  overflowWrap: 'anywhere',
  textDecorationLine: 'underline',
  textDecorationThickness: '1px',
  textUnderlineOffset: '0.2em',
  _hoverable: { _hover: { textDecorationThickness: '2px' } },
});

// A link inside a sentence.
export function TextLink(props: TextLinkProps) {
  const { children, ...linkProps } = props;

  return (
    <a {...linkProps} className={linkStyles}>
      {children}
    </a>
  );
}
