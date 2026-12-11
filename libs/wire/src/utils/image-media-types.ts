// The image types a model input carries, which every model API that nixie reaches reads.
export const imageMediaTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;

export type ImageMediaType = (typeof imageMediaTypes)[number];
