import { css, cx } from '@heynixie/styled-system';
import { focusRingStyles } from '../../components/focus-ring/focus-ring-styles.ts';
import { Icon } from '../../components/icon/icon.tsx';

// 44 each way to the touch, with the extra pulled back
const buttonStyles = css({
  alignItems: 'center',
  backgroundColor: '[transparent]',
  borderRadius: 'round',
  color: 'text',
  cursor: 'pointer',
  display: 'flex',
  flexShrink: 0,
  height: '44',
  justifyContent: 'center',
  marginBlock: '[-10px]',
  marginLeft: '[-14px]',
  marginRight: '[-4px]',
  padding: '0',
  width: '44',
});

interface BackToTopicsProps {
  readonly onBack: () => void;
}

export function BackToTopics(props: BackToTopicsProps) {
  return (
    <button
      aria-label="All topics"
      className={cx(buttonStyles, focusRingStyles)}
      onClick={props.onBack}
      type="button"
    >
      <Icon name="back" size="20" />
    </button>
  );
}
