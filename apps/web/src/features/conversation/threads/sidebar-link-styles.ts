import { css } from '@heynixie/design-system/css';

// A link in the list of threads beside a page, drawn as the links of every other area are.
export const sidebarLinkStyles = css({
  alignItems: 'center',
  borderRadius: 'xl',
  color: 'text',
  display: 'flex',
  gap: '2',
  minHeight: '11',
  minWidth: '0',
  overflowWrap: 'anywhere',
  paddingBlock: '2',
  paddingInline: '3',
  textStyle: 'listWords',
  'li > &': { flex: '1' },
  _currentPage: { backgroundColor: 'bg.slip', textStyle: 'menuPlace' },
  _focusVisible: { outlineOffset: '-3px' },
  _hoverable: { _hover: { backgroundColor: 'bg.slip' } },
});
