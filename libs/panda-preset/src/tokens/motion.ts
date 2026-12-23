export const motion = {
  durations: {
    press: { value: '80ms' },
    settle: { value: '160ms' },
    open: { value: '220ms' },
  },
  easings: {
    spring: { value: 'cubic-bezier(.3,1.5,.5,1)' },
    open: { value: 'cubic-bezier(.2,.8,.2,1)' },
  },
  keyframes: {
    // a part that opens measures its content, and gives the height as --height
    expand: { from: { height: '0' }, to: { height: 'var(--height)' } },
    collapse: { from: { height: 'var(--height)' }, to: { height: '0' } },
    fall: { from: { translate: '0 -4px' }, to: { translate: '0 0' } },
  },
};
