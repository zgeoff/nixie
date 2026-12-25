import { css } from '../../styled-system/css';

// A part of a card that opens on a press, ruled off from the rest.
export const cardDisclosure = css({
  borderTopWidth: '1px',
  flexBasis: '100%',
  marginTop: '1',
  minWidth: '0',
  '& > summary': { cursor: 'pointer', fontWeight: 'medium', minHeight: '11', paddingTop: '3' },
});
