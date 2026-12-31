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

export const roleSchema = z.enum(['owner', 'admin', 'staff']);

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

/** Masa simpan paling lama untuk paket berbayar. */
export const MAX_RETENTION_DAYS = 30;
/** Booth tetap masih berjalan selama ini setelah paketnya habis. */
export const GRACE_DAYS = 3;
/** Booth tetap harus terhubung ke server minimal sekali dalam jangka ini. */
export const OFFLINE_DAYS = 7;

const eventKind = z.enum(['event', 'booth']);
const planKind = z.enum(['event', 'booth', 'any']);

const eventFields = {
  name: z.string().trim().min(1).max(120),
  startsAt: time,
  /** Null untuk booth tetap, yang berjalan selama paketnya aktif. */
  endsAt: time.nullable(),
  timezone,
  retentionDays: z.number().int().min(1).max(MAX_RETENTION_DAYS),
  /** Yang membatasi satu sesi tamu: waktu, jumlah ulang per foto, atau tidak dibatasi. */
  sessionLimit: z.enum(['time', 'retakes', 'free']),
  /** Termasuk memilih frame dan warna film. Berlaku bila `sessionLimit` adalah `time`. */
  sessionMinutes: z.number().int().min(1).max(30),
  /** Per foto. Berlaku bila `sessionLimit` adalah `retakes`; nol berarti foto beruntun. */
  maxRetakes: z.number().int().min(0).max(5),
  shareRawPhotos: z.boolean(),
  /** Tombol “Foto lagi” di layar hasil. */
  photoAgain: z.boolean(),
  branding: brandingSchema,
};

const endsAfterStart = (e: { startsAt?: string | undefined; endsAt?: string | null | undefined }) =>
  !e.startsAt || !e.endsAt || Date.parse(e.endsAt) > Date.parse(e.startsAt);
const endsAfterStartMessage = { message: 'Waktu selesai harus setelah mulai', path: ['endsAt'] };

export const createEventSchema = z
  .strictObject({
    ...eventFields,
    timezone: timezone.default('Asia/Jakarta'),
    retentionDays: eventFields.retentionDays.default(30),
    sessionLimit: eventFields.sessionLimit.default('time'),
    sessionMinutes: eventFields.sessionMinutes.default(3),
    maxRetakes: eventFields.maxRetakes.default(2),
    shareRawPhotos: z.boolean().default(true),
    kind: eventKind.default('event'),
    /** Bila kosong: menyala untuk event, mati untuk booth tetap supaya tidak ada sesi gratis. */
    photoAgain: z.boolean().optional(),
    branding: brandingSchema.default({}),
  })
  .refine((e) => (e.kind === 'booth') === (e.endsAt === null), {
    message: 'Hanya booth tetap yang tidak punya waktu selesai',
    path: ['endsAt'],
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

/** `scheduled`: sudah dibayar, event belum mulai. `grace`: lewat waktu, tetapi masih boleh dipakai. */
export const planStateSchema = z.enum(['scheduled', 'active', 'grace', 'expired']);

export const eventPlanSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    state: planStateSchema,
    startsAt: time,
    endsAt: time,
    /** Termasuk tenggang. Setelah ini booth tidak menerima tamu baru. */
    usableUntil: time,
    devices: z.number().int(),
  })
  .meta({ id: 'EventPlan' });

export const eventSchema = z
  .object({
    id,
    ...eventFields,
    kind: eventKind,
    status: eventStatusSchema,
    tier: z.enum(['free', 'paid']),
    plan: z.union([eventPlanSchema, z.null()]),
    /** Paket yang diajukan dan belum diperiksa. */
    requestedPlan: z.string().nullable(),
    templateIds: z.array(id),
  })
  .meta({ id: 'Event' });

export const setEventTemplatesSchema = z
  .strictObject({ templateIds: z.array(id).min(1).max(4) })
  .refine((b) => new Set(b.templateIds).size === b.templateIds.length, {
    message: 'Template tidak boleh ganda',
  })
  .meta({ id: 'SetEventTemplates' });

// ---- Paket
export const planSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: planKind,
    /** Rupiah, tanpa desimal. */
    price: z.number().int(),
    days: z.number().int(),
    devices: z.number().int(),
    /** Bisa diajukan penyewa. Paket lain hanya dipasang pemilik sawostudio. */
    offered: z.boolean(),
  })
  .meta({ id: 'Plan' });

export const updatePlanSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(60),
    price: z.number().int().min(0).max(1_000_000_000),
    days: z.number().int().min(1).max(3650),
    devices: z.number().int().min(1).max(50),
    offered: z.boolean(),
  })
  .meta({ id: 'UpdatePlan' });

export const createOrderSchema = z
  .strictObject({ planId: z.string().min(1).max(40) })
  .meta({ id: 'CreateOrder' });

export const orderSchema = z
  .object({
    id,
    eventId: id,
    eventName: z.string(),
    planName: z.string(),
    price: z.number().int(),
    days: z.number().int(),
    status: z.enum(['requested', 'active', 'rejected']),
    requestedAt: time,
    decidedAt: time.nullable(),
    startsAt: time.nullable(),
    endsAt: time.nullable(),
    /** Alasan penolakan. */
    note: z.string().nullable(),
  })
  .meta({ id: 'Order' });

const reason = z.string().trim().min(3).max(200);

export const activateOrderSchema = z
  .strictObject({ paymentReference: z.string().trim().min(3).max(120) })
  .meta({ id: 'ActivateOrder' });
export const rejectOrderSchema = z.strictObject({ reason }).meta({ id: 'RejectOrder' });

/** Dipakai pemilik sawostudio untuk bonus hari, ganti paket, atau acara yang diundur. */
export const adjustPlanSchema = z
  .strictObject({
    planId: z.string().min(1).max(40),
    endsAt: time,
    devices: z.number().int().min(1).max(50),
    /** Memindahkan jadwal event yang paketnya sudah berjalan. */
    eventStartsAt: time.optional(),
    reason,
  })
  .meta({ id: 'AdjustPlan' });

export const suspensionSchema = z
  .strictObject({ suspended: z.boolean(), reason })
  .meta({ id: 'Suspension' });

// ---- Ringkasan
export const summarySchema = z
  .object({
    /** Alasan bila sawostudio menghentikan sementara usaha ini. */
    suspended: z.string().nullable(),
    sessionsToday: z.number().int(),
    /** Tujuh hari terakhir, terlama lebih dulu. Hari di zona Asia/Jakarta. */
    sessionsByDay: z.array(z.object({ day: z.string(), total: z.number().int() })),
    photosTotal: z.number().int(),
    photosSent: z.number().int(),
    boothsOnline: z.number().int(),
    boothsTotal: z.number().int(),
    events: z.array(
      z.object({
        id,
        name: z.string(),
        kind: eventKind,
        startsAt: time,
        timezone: z.string(),
        sessions: z.number().int(),
      }),
    ),
    /** Paket yang segera habis atau sudah habis, paling mendesak lebih dulu. */
    plans: z.array(
      z.object({ eventId: id, eventName: z.string(), planName: z.string(), endsAt: time }),
    ),
  })
  .meta({ id: 'Summary' });

// ---- Pemilik sawostudio
export const adminOrderSchema = z
  .object({
    ...orderSchema.shape,
    organizationId: id,
    organizationName: z.string(),
    requestedBy: z.string(),
    paymentReference: z.string().nullable(),
  })
  .meta({ id: 'AdminOrder' });

export const adminSummarySchema = z
  .object({
    customers: z.number().int(),
    activeCustomers: z.number().int(),
    pendingOrders: z.number().int(),
    revenueThisMonth: z.number().int(),
    /** Enam bulan terakhir, terlama lebih dulu. */
    revenueByMonth: z.array(z.object({ month: z.string(), total: z.number().int() })),
    boothsOnline: z.number().int(),
    boothsTotal: z.number().int(),
    sessionsToday: z.number().int(),
    attention: z.array(
      z.object({
        kind: z.enum(['order', 'expiring', 'offline']),
        organizationId: id,
        organizationName: z.string(),
        subject: z.string(),
        at: time,
      }),
    ),
  })
  .meta({ id: 'AdminSummary' });

export const customerSchema = z
  .object({
    id,
    name: z.string(),
    ownerEmail: z.string(),
    createdAt: time,
    suspended: z.boolean(),
    plans: z.array(z.string()),
    /** Paket aktif yang paling cepat habis. */
    nextExpiry: time.nullable(),
    booths: z.number().int(),
    sessions30Days: z.number().int(),
    storageBytes: z.number().int(),
  })
  .meta({ id: 'Customer' });

export const customerDetailSchema = z
  .object({
    ...customerSchema.shape,
    suspendedReason: z.string().nullable(),
    members: z.array(z.object({ email: z.string(), role: roleSchema })),
    /** Hanya angka dan status. Foto tamu tidak pernah dikirim ke pemilik sawostudio. */
    events: z.array(
      z.object({
        id,
        name: z.string(),
        kind: eventKind,
        status: eventStatusSchema,
        startsAt: time,
        endsAt: time.nullable(),
        timezone: z.string(),
        planId: z.string().nullable(),
        planName: z.string().nullable(),
        paidFrom: time.nullable(),
        paidUntil: time.nullable(),
        devices: z.number().int(),
        sessions: z.number().int(),
      }),
    ),
    orders: z.array(adminOrderSchema),
    history: z.array(
      z.object({
        id,
        at: time,
        actor: z.string(),
        action: z.string(),
        note: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'CustomerDetail' });

// ---- Template
export const createTemplateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(80),
    layoutId: layoutSchema.shape.id,
    /** Frame milik sendiri. Ukurannya harus sama dengan kanvas layout. */
    frameId: id.nullable().default(null),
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
    /** Alamat gambarnya hanya berlaku sebentar. */
    frame: z.union([z.object({ id, url: z.string() }), z.null()]),
  })
  .meta({ id: 'Template' });

// ---- File
/** Kirim file ke `url` dengan PUT dan semua `headers`. Berlaku 15 menit. */
export const uploadSchema = z
  .object({ id, url: z.string(), headers: z.record(z.string(), z.string()) })
  .meta({ id: 'Upload' });

export const createFrameSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(80),
    layoutId: layoutSchema.shape.id,
    bytes: z.number().int().positive().max(8_000_000),
  })
  .meta({ id: 'CreateFrame' });

export const frameSchema = z
  .object({
    id,
    name: z.string(),
    width: z.number().int(),
    height: z.number().int(),
    url: z.string(),
  })
  .meta({ id: 'Frame' });

// ---- Booth
export const boothConfigSchema = z
  .object({ booth: z.object({ id, name: z.string() }), event: z.union([eventSchema, z.null()]) })
  .extend({
    templates: z.array(savedTemplateSchema),
    limits: z.object({
      /** Null berarti tanpa batas. Booth berhenti menerima tamu baru saat batas tercapai. */
      maxSessions: z.number().int().nullable(),
      sessionsUsed: z.number().int(),
      watermark: z.boolean(),
      /** Batasnya hanya untuk mencoba sebelum event mulai, lalu dilepas pada waktu ini. */
      limitedUntil: time.nullable(),
    }),
    access: z.object({
      /** sawostudio menghentikan sementara usaha ini. */
      suspended: z.boolean(),
      /** Setelah ini booth tidak menerima tamu baru. Null berarti tidak ada batas. */
      until: time.nullable(),
      /** Akhir paket sebelum tenggang, untuk mengingatkan operator. */
      paidUntil: time.nullable(),
      /** Booth berhenti bila tidak terhubung selama ini. */
      offlineDays: z.number().int().nullable(),
      /** Jam server, supaya jam laptop yang diubah tidak berpengaruh. */
      serverTime: time,
    }),
    /** Awal alamat galeri tamu, untuk kode QR. */
    galleryUrl: z.string(),
  })
  .meta({ id: 'BoothConfig' });

export const heartbeatSchema = z
  .strictObject({
    appVersion: z.string().max(40),
    cameraOk: z.boolean(),
    pendingUploads: z.number().int().min(0).max(100_000),
    freeBytes: z.number().int().min(0).nullable(),
  })
  .meta({ id: 'Heartbeat' });
export type Heartbeat = z.infer<typeof heartbeatSchema>;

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
  .object({
    id,
    status: sessionStatus,
    expiresAt: time,
    /** Hanya file yang belum diterima. Kirim ulang permintaan ini bila alamatnya kedaluwarsa. */
    uploads: z.array(uploadSchema),
  })
  .meta({ id: 'CreatedSession' });

export const completeSessionSchema = z
  .strictObject({ files: z.array(id).min(1).max(9) })
  .meta({ id: 'CompleteSession' });

export const completedSessionSchema = z
  .object({
    /** `ready` setelah strip dan versi galerinya diterima, tanpa menunggu foto satuan. */
    status: sessionStatus,
    received: z.array(id),
  })
  .meta({ id: 'CompletedSession' });

export const boothDeletionsSchema = z
  .object({ sessionIds: z.array(id) })
  .meta({ id: 'BoothDeletions' });

// ---- Galeri
export const sessionSchema = z
  .object({
    id,
    status: sessionStatus,
    capturedAt: time,
    expiresAt: time,
    galleryOptIn: z.boolean(),
    photoCount: z.number().int(),
    /** Null selama filenya belum diterima. Berlaku 10 menit. */
    thumbUrl: z.string().nullable(),
    stripUrl: z.string().nullable(),
  })
  .meta({ id: 'Session' });

export const guestSessionSchema = z
  .object({
    status: z.literal('ready'),
    eventName: z.string(),
    capturedAt: time,
    expiresAt: time,
    photos: z.array(
      z.object({
        id,
        kind: z.enum(['raw', 'strip', 'web', 'thumb']),
        slotIndex: z.number().int().nullable(),
        /** Berlaku 10 menit. */
        url: z.string(),
        downloadUrl: z.string(),
      }),
    ),
    /** Masih ada foto satuan yang sedang dikirim booth. */
    morePending: z.boolean(),
  })
  .meta({ id: 'GuestSession' });

export const processingSchema = z
  .object({ status: z.literal('processing') })
  .meta({ id: 'Processing' });

const galleryVisibility = z.enum(['private', 'link', 'passcode']);

export const eventGallerySchema = z
  .object({
    visibility: galleryVisibility,
    url: z.string(),
    /** Hanya terisi tepat setelah kodenya dibuat. */
    code: z.string().nullable(),
  })
  .meta({ id: 'EventGallery' });

export const updateGallerySchema = z
  .strictObject({ visibility: galleryVisibility, newCode: z.boolean().default(false) })
  .meta({ id: 'UpdateGallery' });

export const sharedGallerySchema = z
  .object({
    eventName: z.string(),
    items: z.array(z.object({ id, thumbUrl: z.string(), url: z.string() })),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'SharedGallery' });

export const deletionRequestSchema = z
  .strictObject({ reason: z.string().trim().max(500).optional() })
  .meta({ id: 'DeletionRequest' });

export const acceptedSchema = z.object({ status: z.literal('deleting') }).meta({ id: 'Accepted' });

export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

// ---- Paket gratis
/** Dicek sebelum tamu mulai berfoto. Server tidak pernah menolak foto yang sudah diambil. */
export const FREE_PLAN = { eventsPerMonth: 1, sessionsPerEvent: 30, retentionDays: 7 } as const;

// ---- Akun dan organisasi
const organizationName = z.string().trim().min(1).max(80);

export const organizationSchema = z
  .object({ id, name: z.string(), role: roleSchema })
  .meta({ id: 'Organization' });

export const createOrganizationSchema = z
  .strictObject({ name: organizationName })
  .meta({ id: 'CreateOrganization' });

export const meSchema = z
  .object({
    user: z.object({
      id,
      email: z.string(),
      twoFactor: z.boolean(),
      platformAdmin: z.boolean(),
    }),
    /** Organisasi yang dipakai permintaan ini, dipilih lewat header X-Org-Id. */
    current: z.union([organizationSchema, z.null()]),
    organizations: z.array(organizationSchema),
  })
  .meta({ id: 'Me' });

export const memberSchema = z
  .object({ userId: id, email: z.string(), role: roleSchema, joinedAt: time })
  .meta({ id: 'Member' });

export const changeRoleSchema = z.strictObject({ role: roleSchema }).meta({ id: 'ChangeRole' });

export const createInvitationSchema = z
  .strictObject({ email: z.email().max(254), role: z.enum(['admin', 'staff']) })
  .meta({ id: 'CreateInvitation' });

export const invitationSchema = z
  .object({ id, email: z.string(), role: z.enum(['admin', 'staff']), expiresAt: time })
  .meta({ id: 'Invitation' });

export const createdInvitationSchema = z
  .object({ ...invitationSchema.shape, token: z.string() })
  .meta({ id: 'CreatedInvitation' });

export const acceptInvitationSchema = z
  .strictObject({ token: z.string().min(1).max(200) })
  .meta({ id: 'AcceptInvitation' });

// ---- Pairing
/** Tanpa 0, O, 1, dan I, supaya tidak salah baca saat diketik di booth. */
export const PAIRING_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const boothName = z.string().trim().min(1).max(60);

export const createPairingCodeSchema = z
  .strictObject({ boothName })
  .meta({ id: 'CreatePairingCode' });

export const pairingCodeSchema = z
  .object({ code: z.string(), expiresAt: time })
  .meta({ id: 'PairingCode' });

export const pairBoothSchema = z
  .strictObject({
    /** Huruf kecil, spasi, dan tanda hubung diterima. */
    code: z
      .string()
      .max(40)
      .transform((code) => code.toUpperCase().replace(/[\s-]/g, '')),
  })
  .meta({ id: 'PairBooth' });

export const pairedBoothSchema = z
  .object({ boothId: id, token: z.string(), tokenExpiresAt: time })
  .meta({ id: 'PairedBooth' });

export const boothSchema = z
  .object({
    id,
    name: z.string(),
    status: z.enum(['connected', 'moved', 'revoked']),
    lastSeenAt: time.nullable(),
    health: z.union([heartbeatSchema, z.null()]),
  })
  .meta({ id: 'Booth' });

// ---- Tipe untuk aplikasi
export type Event = z.output<typeof eventSchema>;
export type CreateEvent = z.input<typeof createEventSchema>;
export type UpdateEvent = z.input<typeof updateEventSchema>;
export type CreateTemplate = z.input<typeof createTemplateSchema>;
export type SavedTemplate = z.output<typeof savedTemplateSchema>;
export type Session = z.output<typeof sessionSchema>;
export type EventPlan = z.output<typeof eventPlanSchema>;
export type Plan = z.output<typeof planSchema>;
export type UpdatePlan = z.input<typeof updatePlanSchema>;
export type Order = z.output<typeof orderSchema>;
export type AdjustPlan = z.input<typeof adjustPlanSchema>;
export type Summary = z.output<typeof summarySchema>;
export type AdminOrder = z.output<typeof adminOrderSchema>;
export type AdminSummary = z.output<typeof adminSummarySchema>;
export type Customer = z.output<typeof customerSchema>;
export type CustomerDetail = z.output<typeof customerDetailSchema>;
export type Role = z.output<typeof roleSchema>;
export type Organization = z.output<typeof organizationSchema>;
export type Me = z.output<typeof meSchema>;
export type Member = z.output<typeof memberSchema>;
export type Invitation = z.output<typeof invitationSchema>;
export type CreatedInvitation = z.output<typeof createdInvitationSchema>;
export type PairingCode = z.output<typeof pairingCodeSchema>;
export type PairedBooth = z.output<typeof pairedBoothSchema>;
export type Booth = z.output<typeof boothSchema>;
export type BoothConfig = z.output<typeof boothConfigSchema>;
export type Frame = z.output<typeof frameSchema>;
export type CreateFrame = z.input<typeof createFrameSchema>;
export type Upload = z.output<typeof uploadSchema>;
export type CreatedSession = z.output<typeof createdSessionSchema>;
export type CompletedSession = z.output<typeof completedSessionSchema>;
export type BoothDeletions = z.output<typeof boothDeletionsSchema>;
export type EventGallery = z.output<typeof eventGallerySchema>;
export type UpdateGallery = z.input<typeof updateGallerySchema>;
export type SharedGallery = z.output<typeof sharedGallerySchema>;
export type GuestSession = z.output<typeof guestSessionSchema>;
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
