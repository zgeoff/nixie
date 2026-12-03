// The JSON schema of the field that names one stored image, which the image tools share.
export const imageIDInput = {
  type: 'string',
  minLength: 1,
  description: 'The ID of the image, as image.list or image.draw shows it, such as k3v9q2m7xa.',
};
