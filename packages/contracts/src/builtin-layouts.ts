import { z } from 'zod';
import { strip4 } from './builtin-templates';
import { canvasSchema, slotsSchema, type TemplateText } from './template';

export const layoutSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  version: z.number().int().positive(),
  name: z.string().min(1),
  canvas: canvasSchema,
  slots: slotsSchema,
});
export type Layout = z.infer<typeof layoutSchema>;

const background = '#FCFAF4';

/** Layout bawaan. ID dan versi tidak boleh dipakai ulang untuk susunan yang berbeda. */
export const builtinLayouts: Layout[] = z.array(layoutSchema).parse([
  { id: 'strip-4', version: 1, name: 'Strip 4 foto', canvas: strip4.canvas, slots: strip4.slots },
  {
    id: 'strip-3',
    version: 1,
    name: 'Strip 3 foto',
    canvas: { width: 600, height: 1800, dpi: 300, background },
    slots: [0.02, 0.3, 0.58].map((y) => ({ x: 0.05, y, w: 0.9, h: 0.27 })),
  },
  {
    id: 'kartu-4',
    version: 1,
    name: 'Kartu 4 foto',
    canvas: { width: 1200, height: 1800, dpi: 300, background },
    slots: [0.025, 0.445].flatMap((y) => [0.035, 0.51].map((x) => ({ x, y, w: 0.455, h: 0.405 }))),
  },
  {
    id: 'kartu-1',
    version: 1,
    name: 'Kartu 1 foto',
    canvas: { width: 1800, height: 1200, dpi: 300, background },
    slots: [{ x: 0.03, y: 0.045, w: 0.94, h: 0.8 }],
  },
]);

const nameAndDate = (sizes: [number, number], y: [number, number]): TemplateText[] => [
  { value: '{{event.name}}', x: 0.5, y: y[0], size: sizes[0], color: '#1B1A17', font: 'display' },
  { value: '{{event.date}}', x: 0.5, y: y[1], size: sizes[1], color: '#1B1A17', font: 'body' },
];
const textsByLayout: Record<string, TemplateText[]> = {
  'strip-4': strip4.texts,
  'strip-3': nameAndDate([46, 28], [0.905, 0.945]),
  'kartu-4': nameAndDate([68, 40], [0.905, 0.95]),
  'kartu-1': nameAndDate([68, 40], [0.905, 0.96]),
};

/** Nama dan tanggal event di ruang kosong layout. */
export const defaultTexts = (layoutId: string): TemplateText[] => textsByLayout[layoutId] ?? [];
