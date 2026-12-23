export const fonts = {
  name: { value: 'Gabarito, sans-serif' },
  words: { value: "'DM Sans', sans-serif" },
};

// The name face names a thing, and the words face explains it. The words face is set without kerning,
// which keeps its lines breaking where nixie's screens were drawn to break. A line height in pixels
// is the style's ratio rounded to whole pixels.
export const textStyles = {
  pageTitle: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '46px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  pageTitlePhone: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '36px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  openedTitle: {
    value: { fontFamily: '{fonts.name}', fontSize: '22px', fontWeight: '700', lineHeight: '1.2' },
  },
  cardName: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '22px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  waitingTitle: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '17.5px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  shelfName: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '17px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  menuPlace: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '17px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  menuGroup: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '15.5px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  block: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '15.5px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  chip: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '15.5px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  tapLabel: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '14.5px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  press: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '16.5px',
      fontWeight: '500',
      lineHeight: 'normal',
    },
  },
  pressBright: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '16.5px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  pressSmall: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '15.5px',
      fontWeight: '500',
      lineHeight: 'normal',
    },
  },
  pressLarge: {
    value: {
      fontFamily: '{fonts.name}',
      fontSize: '18px',
      fontWeight: '600',
      lineHeight: 'normal',
    },
  },
  reply: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '18px',
      fontWeight: '400',
      lineHeight: '1.56',
    },
  },
  replyPhone: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '17px',
      fontWeight: '400',
      lineHeight: '1.56',
    },
  },
  message: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '17px',
      fontWeight: '400',
      lineHeight: '1.45',
    },
  },
  messagePhone: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '16.5px',
      fontWeight: '400',
      lineHeight: '1.45',
    },
  },
  lead: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '18px',
      fontWeight: '400',
      lineHeight: 'normal',
    },
  },
  leadPhone: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '17px',
      fontWeight: '400',
      lineHeight: '1.4',
    },
  },
  field: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '17px',
      fontWeight: '400',
      lineHeight: 'normal',
    },
  },
  memoryWords: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '16.5px',
      fontWeight: '400',
      lineHeight: '1.5',
    },
  },
  menuItem: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '16px',
      fontWeight: '400',
      lineHeight: 'normal',
    },
  },
  more: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '16px',
      fontWeight: '500',
      lineHeight: 'normal',
    },
  },
  reason: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '15.5px',
      fontWeight: '400',
      lineHeight: '1.4',
    },
  },
  quietAction: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '15.5px',
      fontWeight: '400',
      lineHeight: '1.4',
    },
  },
  note: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '14.5px',
      fontWeight: '400',
      lineHeight: 'normal',
    },
  },
  noteStrong: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '14.5px',
      fontWeight: '500',
      lineHeight: 'normal',
    },
  },
  trace: {
    value: {
      fontKerning: 'none',
      fontFamily: '{fonts.words}',
      fontSize: '14px',
      fontWeight: '400',
      lineHeight: 'normal',
    },
  },
};
