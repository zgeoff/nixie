export const IMAGE_SUBJECT_TYPE = 'images.image';

// Marks each change of the settings, so the page makes one at a time.
export const SETTINGS_CHANGE_KEY = ['images-settings-change'] as const;

// The sizes that a provider draws at, with the words for each.
export const SIZES = [
  { size: '1024x1024', label: 'Square' },
  { size: '1536x1024', label: 'Wide' },
  { size: '1024x1536', label: 'Tall' },
] as const;
