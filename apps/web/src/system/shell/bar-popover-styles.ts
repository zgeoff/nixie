import { css } from '@heynixie/design-system/css';

// What a control in the top bar of a thread opens. It lies over the messages, so they keep their
// room and their place.
export const barPopoverStyles = css({
  backgroundColor: 'bg.card',
  borderRadius: 'panel',
  borderWidth: 'thin',
  borderColor: 'border.slip',
  boxShadow: 'inset 0 0 0 0.75px {colors.border.slip}, 5px 5px {colors.bg.slip}',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  insetInline: '3',
  maxHeight: 'min(36rem, max(9rem, var(--panel-room, 60dvh)))',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingBlock: '4',
  position: 'absolute',
  top: '100%',
  zIndex: '4',
});
