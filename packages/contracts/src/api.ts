import { z } from 'zod';
import { layoutSchema } from './builtin-layouts';
import { templateTextSchema } from './template';

const id = z.uuid();
const time = z.iso.datetime({ offset: true });
/** SHA-256 dalam base64url: 32 byte menjadi 43 karakter. */
const sha256 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const errorSchema = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      requestId: z.string(),
      details: z.unknown().optional(),
    }),
  })
  .meta({ id: 'Error' });

// ---- Event
export const eventStatusSchema = z.enum(['draft', 'published', 'live', 'ended', 'archived']);

export const brandingSchema = z
  .object({
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    headline: z.string().max(80),
  })
  .partial();

const timezone = z.string().refine(
  (tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Zona waktu tidak dikenal' },
);

const eventFields = {
  name: z.string().trim().min(1).max(120),
  startsAt: time,
  endsAt: time,
  timezone,
  retentionDays: z.number().int().min(1).max(90),
  maxRetakes: z.number().int().min(0).max(5),
  shareRawPhotos: z.boolean(),
  branding: brandingSchema,
};

const endsAfterStart = (e: { startsAt?: string | undefined; endsAt?: string | undefined }) =>
  !e.startsAt || !e.endsAt || Date.parse(e.endsAt) > Date.parse(e.startsAt);
const endsAfterStartMessage = { message: 'Waktu selesai harus setelah mulai', path: ['endsAt'] };

export const createEventSchema = z
  .strictObject({
    ...eventFields,
    timezone: timezone.default('Asia/Jakarta'),
    retentionDays: eventFields.retentionDays.default(30),
    maxRetakes: eventFields.maxRetakes.default(1),
    shareRawPhotos: z.boolean().default(true),
    branding: brandingSchema.default({}),
  })
  .refine(endsAfterStart, endsAfterStartMessage)
  .meta({ id: 'CreateEvent' });

export const updateEventSchema = z
  .strictObject(eventFields)
  .partial()
  .refine((e) => Object.keys(e).length > 0, { message: 'Tidak ada yang diubah' })
  .refine(endsAfterStart, endsAfterStartMessage)
  .meta({ id: 'UpdateEvent' });

export const duplicateEventSchema = z
  .strictObject({ startsAt: time, endsAt: time, name: eventFields.name.optional() })
  .refine(endsAfterStart, endsAfterStartMessage)
  .meta({ id: 'DuplicateEvent' });

export const eventSchema = z
  .object({
    id,
    ...eventFields,
    status: eventStatusSchema,
    tier: z.enum(['free', 'paid']),
    activationRequested: z.boolean(),
    templateIds: z.array(id),
  })
  .meta({ id: 'Event' });

export const setEventTemplatesSchema = z
  .strictObject({ templateIds: z.array(id).min(1).max(4) })
  .refine((b) => new Set(b.templateIds).size === b.templateIds.length, {
    message: 'Template tidak boleh ganda',
  })
  .meta({ id: 'SetEventTemplates' });

export const activateEventSchema = z
  .strictObject({ paymentReference: z.string().trim().min(3).max(120) })
  .meta({ id: 'ActivateEvent' });

export const activationSchema = z
  .object({ eventId: id, tier: z.literal('paid'), paymentReference: z.string() })
  .meta({ id: 'Activation' });

// ---- Template
export const createTemplateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(80),
    layoutId: layoutSchema.shape.id,
    texts: z.array(templateTextSchema).max(6).default([]),
  })
  .meta({ id: 'CreateTemplate' });

export const savedTemplateSchema = z
  .object({
    id,
    name: z.string(),
    version: z.number().int(),
    layout: layoutSchema,
    texts: z.array(templateTextSchema),
  })
  .meta({ id: 'Template' });

// ---- Booth
export const boothConfigSchema = z
  .object({ booth: z.object({ id, name: z.string() }), event: z.union([eventSchema, z.null()]) })
  .extend({ templates: z.array(savedTemplateSchema) })
  .meta({ id: 'BoothConfig' });

export const heartbeatSchema = z
  .strictObject({
    appVersion: z.string().max(40),
    cameraOk: z.boolean(),
    pendingUploads: z.number().int().min(0).max(100_000),
    freeBytes: z.number().int().min(0).nullable(),
  })
  .meta({ id: 'Heartbeat' });

const photoFile = z.discriminatedUnion('kind', [
  z.strictObject({
    id,
    kind: z.literal('raw'),
    slotIndex: z.number().int().min(0).max(5),
    bytes: z.number().int().positive().max(25_000_000),
    contentType: z.literal('image/jpeg'),
  }),
  z.strictObject({
    id,
    kind: z.enum(['strip', 'web', 'thumb']),
    bytes: z.number().int().positive().max(25_000_000),
    contentType: z.enum(['image/jpeg', 'image/webp']),
  }),
]);

export const createSessionSchema = z
  .strictObject({
    id,
    eventId: id,
    templateId: id,
    templateVersion: z.number().int().positive(),
    capturedAt: time,
    consent: z.strictObject({ version: z.string().min(1).max(40), galleryOptIn: z.boolean() }),
    qrTokenHash: sha256,
    files: z.array(photoFile).min(1).max(9),
  })
  .refine((s) => s.files.some((f) => f.kind === 'strip'), {
    message: 'Sesi harus berisi strip',
    path: ['files'],
  })
  .refine(
    (s) =>
      new Set(s.files.map((f) => (f.kind === 'raw' ? `raw-${f.slotIndex}` : f.kind))).size ===
      s.files.length,
    { message: 'File ganda', path: ['files'] },
  )
  .meta({ id: 'CreateSession' });
export type CreateSession = z.infer<typeof createSessionSchema>;

const sessionStatus = z.enum(['uploading', 'ready', 'deleting', 'deleted']);

export const createdSessionSchema = z
  .object({ id, status: sessionStatus, expiresAt: time })
  .meta({ id: 'CreatedSession' });

// ---- Galeri
export const sessionSchema = z
  .object({
    id,
    status: sessionStatus,
    capturedAt: time,
    expiresAt: time,
    galleryOptIn: z.boolean(),
    photoCount: z.number().int(),
  })
  .meta({ id: 'Session' });

export const guestSessionSchema = z
  .object({
    status: z.literal('ready'),
    eventName: z.string(),
    capturedAt: time,
    expiresAt: time,
    photos: z.array(z.object({ id, kind: z.string(), slotIndex: z.number().int().nullable() })),
  })
  .meta({ id: 'GuestSession' });

export const processingSchema = z
  .object({ status: z.literal('processing') })
  .meta({ id: 'Processing' });

export const deletionRequestSchema = z
  .strictObject({ reason: z.string().trim().max(500).optional() })
  .meta({ id: 'DeletionRequest' });

export const acceptedSchema = z.object({ status: z.literal('deleting') }).meta({ id: 'Accepted' });

export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
