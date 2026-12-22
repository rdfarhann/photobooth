import { z } from 'zod';

const unit = z.number().min(0).max(1);

/** Posisi memakai pecahan 0–1 terhadap kanvas, sehingga template tidak terikat resolusi. */
export const slotSchema = z
  .object({ x: unit, y: unit, w: unit.gt(0), h: unit.gt(0) })
  .refine((s) => s.x + s.w <= 1 + 1e-9 && s.y + s.h <= 1 + 1e-9, {
    message: 'Slot keluar dari kanvas',
  });

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const canvasSchema = z.object({
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
  dpi: z.number().int().positive(),
  background: hexColor,
});

export const templateTextSchema = z.object({
  value: z.string().max(120),
  x: unit,
  y: unit,
  size: z.number().positive().max(400),
  color: hexColor,
  font: z.enum(['display', 'body']).default('body'),
});

export const slotsSchema = z.array(slotSchema).min(1).max(6);

export const templateSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().min(1),
  canvas: canvasSchema,
  slots: slotsSchema,
  texts: z.array(templateTextSchema).max(6).default([]),
});

export type Slot = z.infer<typeof slotSchema>;
export type Template = z.infer<typeof templateSchema>;
export type Canvas = z.infer<typeof canvasSchema>;
export type TemplateText = z.infer<typeof templateTextSchema>;
