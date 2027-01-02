import { css } from '../styled-system/css';

// The words that say what went wrong, after a small pink mark.
export const errorWordsStyles = css({
  color: 'text',
  display: 'flex',
  alignItems: 'baseline',
  gap: '8px',
  overflowWrap: 'anywhere',
  textStyle: 'noteStrong',
  _before: {
    content: '""',
    width: '10px',
    height: '10px',
    flexShrink: 0,
    borderRadius: '3px',
    borderWidth: '1.5px',
    borderColor: 'border.block',
    backgroundColor: 'bright.pink',
    transform: 'rotate(-8deg)',
  },
});
