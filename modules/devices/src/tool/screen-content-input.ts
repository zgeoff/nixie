import { screenMarkdownLimit } from '@heynixie/contract';

// The JSON schema of one block of screen content, as a tool takes it.
export const screenContentInput = {
  type: 'object',
  description: 'One block of content: markdown with text, or an image with image.',
  properties: {
    kind: {
      type: 'string',
      enum: ['markdown', 'image'],
      description: 'markdown to show text, or image to show a stored image.',
    },
    text: {
      type: 'string',
      minLength: 1,
      maxLength: screenMarkdownLimit,
      description:
        'For markdown, the text, which renders like a reply with no raw HTML, such as ' +
        '"**Bins** go out tonight".',
    },
    image: {
      type: 'string',
      minLength: 1,
      description: 'For an image, its ID from image.list or image.draw, such as k3v9q2m7xa.',
    },
    fit: {
      type: 'string',
      enum: ['whole', 'fill'],
      description:
        'For an image, whole to show all of it on black, or fill to cover the screen and crop ' +
        'what spills over. Leave it out for whole.',
    },
  },
  required: ['kind'],
  additionalProperties: false,
} as const;
