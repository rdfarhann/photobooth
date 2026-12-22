import { z } from 'zod';

const unit = z.number().min(0).max(1);

/** Posisi memakai pecahan 0–1 terhadap kanvas, sehingga template tidak terikat resolusi. */
export const slotSchema = z
  .object({ x: unit, y: unit, w: unit.gt(0), h: unit.gt(0) })
  .refine((s) => s.x + s.w <= 1 + 1e-9 && s.y + s.h <= 1 + 1e-9, {
    message: 'Slot keluar dari kanvas',
  });

export const templateSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().min(1),
  canvas: z.object({
    width: z.number().int().positive().max(4096),
    height: z.number().int().positive().max(4096),
    dpi: z.number().int().positive(),
    background: z.string().regex(/^#[0-9a-f]{6}$/i),
  }),
  slots: z.array(slotSchema).min(1).max(6),
  texts: z
    .array(
      z.object({
        value: z.string(),
        x: unit,
        y: unit,
        size: z.number().positive(),
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
        weight: z.number().int().min(100).max(900).default(400),
      }),
    )
    .default([]),
});

export type Slot = z.infer<typeof slotSchema>;
export type Template = z.infer<typeof templateSchema>;
