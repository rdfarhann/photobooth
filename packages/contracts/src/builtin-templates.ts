import { templateSchema, type Template } from './template';

/** Strip 2×6 inci pada 300 DPI, empat foto. */
export const strip4: Template = templateSchema.parse({
  version: 1,
  name: 'Strip 4 foto',
  canvas: { width: 600, height: 1800, dpi: 300, background: '#FAF7F2' },
  slots: [0.02, 0.235, 0.45, 0.665].map((y) => ({ x: 0.05, y, w: 0.9, h: 0.205 })),
  texts: [
    { value: '{{event.name}}', x: 0.5, y: 0.915, size: 44, color: '#17151F', weight: 700 },
    { value: '{{event.date}}', x: 0.5, y: 0.95, size: 26, color: '#17151F' },
  ],
});
