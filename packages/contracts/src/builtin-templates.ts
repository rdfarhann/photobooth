import { templateSchema, type Template } from './template';

/** Strip 2×6 inci pada 300 DPI, empat foto. */
export const strip4: Template = templateSchema.parse({
  version: 1,
  name: 'Strip 4 foto',
  canvas: { width: 600, height: 1800, dpi: 300, background: '#FCFAF4' },
  slots: [0.02, 0.235, 0.45, 0.665].map((y) => ({ x: 0.05, y, w: 0.9, h: 0.205 })),
  texts: [
    { value: '{{event.name}}', x: 0.5, y: 0.915, size: 46, color: '#1B1A17', font: 'display' },
    { value: '{{event.date}}', x: 0.5, y: 0.95, size: 28, color: '#1B1A17' },
  ],
});
