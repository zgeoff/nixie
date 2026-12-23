// Each light value repeats under _light, so a light part inside a dark page takes it back.
// needsYou, kept, done and lip.yellow keep the palette whole, and no part uses them yet
export const colors = {
  bg: {
    page: { value: { base: '#ffffff', _dark: '#131418', _light: '#ffffff' } },
    card: { value: { base: '#ffffff', _dark: '#202125', _light: '#ffffff' } },
    raised: { value: { base: '#ffffff', _dark: '#3a3b43', _light: '#ffffff' } },
    slip: { value: { base: '#eceff8', _dark: '#292a30', _light: '#eceff8' } },
    waiting: { value: { base: '#e2f2ff', _dark: '#25262b', _light: '#e2f2ff' } },
    needsYou: { value: { base: '#ffe3f0', _dark: '#25262b', _light: '#ffe3f0' } },
    kept: { value: { base: '#fff5c9', _dark: '#25262b', _light: '#fff5c9' } },
    approval: { value: { base: '#ffffff00', _dark: '#25262b', _light: '#ffffff00' } },
    approvalSlip: { value: { base: '#ffe3f0', _dark: '#ff93c1', _light: '#ffe3f0' } },
  },
  text: {
    DEFAULT: { value: { base: '#1d2140', _dark: '#eceef6', _light: '#1d2140' } },
    muted: { value: { base: '#636990', _dark: '#a8aab5', _light: '#636990' } },
    onBright: { value: { base: '#1d2140', _dark: '#161a38', _light: '#1d2140' } },
  },
  border: {
    press: { value: { base: '#1d2140', _dark: 'transparent', _light: '#1d2140' } },
    card: { value: { base: '#1d2140', _dark: '#1d214000', _light: '#1d2140' } },
    slip: { value: { base: '#1d2140', _dark: '#9c9eaa', _light: '#1d2140' } },
    block: { value: { base: '#1d2140', _dark: 'transparent', _light: '#1d2140' } },
    ground: { value: { base: '#1d2140', _dark: '#4c4d56', _light: '#1d2140' } },
    hairline: { value: { base: '#d9dcea', _dark: '#34353c', _light: '#d9dcea' } },
    waiting: { value: { base: '#e2f2ff', _dark: '#8fcbfa', _light: '#e2f2ff' } },
    approval: { value: { base: '#1d2140', _dark: '#25262b', _light: '#1d2140' } },
    done: { value: { base: '#1d2140', _dark: '#8fcbfa', _light: '#1d2140' } },
    focus: { value: { base: '#1d2140', _dark: '#eceef6', _light: '#1d2140' } },
  },
  bright: {
    sky: { value: { base: '#9ad2ff', _dark: '#8fcbfa', _light: '#9ad2ff' } },
    pink: { value: { base: '#ff8fc0', _dark: '#ff93c1', _light: '#ff8fc0' } },
    yellow: { value: { base: '#ffe169', _dark: '#f7d964', _light: '#ffe169' } },
    blank: { value: { base: '#ffffff', _dark: '#dcdfeb', _light: '#ffffff' } },
    bare: { value: { base: '#1d2140', _dark: '#9196ad', _light: '#1d2140' } },
  },
  lip: {
    sky: { value: { base: '#62b4f0', _dark: '#5ba3d8', _light: '#62b4f0' } },
    pink: { value: { base: '#ea6da1', _dark: '#d3659a', _light: '#ea6da1' } },
    yellow: { value: { base: '#f0c53a', _dark: '#d3ae37', _light: '#f0c53a' } },
    plain: { value: { base: '#dfe2f0', _dark: '#292a30', _light: '#dfe2f0' } },
  },
  sheen: {
    plain: { value: { base: '#d3d8ec', _dark: '#55565f', _light: '#d3d8ec' } },
    bright: { value: { base: '#ffffffa6', _dark: '#ffffffa6', _light: '#ffffffa6' } },
  },
};
