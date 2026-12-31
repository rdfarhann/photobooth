import type { Canvas, Heartbeat, Slot, TemplateText } from '@photobooth/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';

/** Bukan `public`, karena Supabase membuka `public` lewat Data API-nya. */
export const app = pgSchema('app');

const bytea = customType<{ data: Uint8Array }>({ dataType: () => 'bytea' });
// Milidetik, sama dengan Date di JavaScript, supaya cursor dan perbandingan tidak meleset.
const time = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const createdAt = () => time('created_at').notNull().defaultNow();

/** Tanpa `app.org_id`, hasilnya NULL dan tidak ada baris yang cocok. */
const currentOrg = sql`nullif(current_setting('app.org_id', true), '')::uuid`;
const tenantPolicy = (column: AnyPgColumn) =>
  pgPolicy('tenant', {
    using: sql`${column} = ${currentOrg}`,
    withCheck: sql`${column} = ${currentOrg}`,
  });

const orgId = () =>
  uuid('org_id')
    .notNull()
    .references(() => organizations.id);

// ---- Identitas
export const organizations = app.table(
  'organizations',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    /** Diatur pemilik sawostudio. Booth berhenti menerima tamu, foto lama tetap bisa dibuka. */
    suspendedAt: time('suspended_at'),
    suspendedReason: text('suspended_reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantPolicy(t.id)],
);

export const orgMembers = app.table(
  'org_members',
  {
    orgId: orgId(),
    /** Sama dengan ID pengguna di Supabase Auth. */
    userId: uuid('user_id').notNull(),
    /** Salinan untuk daftar anggota; sumber aslinya Supabase Auth. */
    email: text('email').notNull().default(''),
    role: text('role', { enum: ['owner', 'admin', 'staff'] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId] }),
    index().on(t.userId),
    check('org_members_role', sql`${t.role} in ('owner', 'admin', 'staff')`),
    tenantPolicy(t.orgId),
  ],
);

export const invitations = app.table(
  'invitations',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    email: text('email').notNull(),
    role: text('role', { enum: ['admin', 'staff'] }).notNull(),
    tokenHash: bytea('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by').notNull(),
    expiresAt: time('expires_at').notNull(),
    acceptedAt: time('accepted_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.orgId, t.createdAt),
    check('invitations_role', sql`${t.role} in ('admin', 'staff')`),
    tenantPolicy(t.orgId),
  ],
);

/** Tidak punya policy: hanya fungsi SECURITY DEFINER yang membacanya. */
export const platformAdmins = app
  .table('platform_admins', { userId: uuid('user_id').primaryKey(), createdAt: createdAt() })
  .enableRLS();

// ---- Paket
/** Katalog untuk semua organisasi. Hanya app.save_plan() yang mengubahnya. */
export const plans = app.table(
  'plans',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['event', 'booth', 'any'] }).notNull(),
    price: integer('price').notNull(),
    days: integer('days').notNull(),
    devices: integer('devices').notNull(),
    offered: boolean('offered').notNull(),
    sortOrder: integer('sort_order').notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: time('updated_at'),
  },
  (t) => [
    check('plans_kind', sql`${t.kind} in ('event', 'booth', 'any')`),
    check('plans_numbers', sql`${t.price} >= 0 and ${t.days} > 0 and ${t.devices} > 0`),
    pgPolicy('read_all', { for: 'select', using: sql`true` }),
  ],
);

// ---- Event dan booth
export const events = app.table(
  'events',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    name: text('name').notNull(),
    /** `booth` adalah booth tetap: berjalan selama paketnya aktif, tanpa waktu selesai. */
    kind: text('kind', { enum: ['event', 'booth'] })
      .notNull()
      .default('event'),
    status: text('status', { enum: ['draft', 'published', 'live', 'ended', 'archived'] })
      .notNull()
      .default('draft'),
    tier: text('tier', { enum: ['free', 'paid'] })
      .notNull()
      .default('free'),
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at'),
    timezone: text('timezone').notNull(),
    retentionDays: integer('retention_days').notNull(),
    // Nilai bawaannya untuk event dari sebelum pilihan ini ada.
    sessionLimit: text('session_limit', { enum: ['time', 'retakes', 'free'] })
      .notNull()
      .default('retakes'),
    sessionMinutes: integer('session_minutes').notNull().default(3),
    maxRetakes: integer('max_retakes').notNull(),
    shareRawPhotos: boolean('share_raw_photos').notNull(),
    photoAgain: boolean('photo_again').notNull().default(true),
    branding: jsonb('branding').$type<{ accent?: string; headline?: string }>().notNull(),
    // Masa aktif. API tidak punya hak mengubahnya; hanya fungsi khusus pemilik sawostudio.
    planId: text('plan_id').references(() => plans.id),
    paidFrom: time('paid_from'),
    paidUntil: time('paid_until'),
    maxDevices: integer('max_devices').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.id, t.orgId),
    index().on(t.orgId, t.startsAt.desc(), t.id.desc()),
    check('events_status', sql`${t.status} in ('draft', 'published', 'live', 'ended', 'archived')`),
    check('events_tier', sql`${t.tier} in ('free', 'paid')`),
    check('events_kind', sql`${t.kind} in ('event', 'booth')`),
    check('events_no_end', sql`(${t.kind} = 'booth') = (${t.endsAt} is null)`),
    check(
      'events_paid',
      sql`(${t.tier} = 'paid') = (${t.paidFrom} is not null) and (${t.paidFrom} is null) = (${t.paidUntil} is null) and ${t.paidUntil} > ${t.paidFrom}`,
    ),
    check('events_time', sql`${t.endsAt} > ${t.startsAt}`),
    check('events_retention', sql`${t.retentionDays} between 1 and 90`),
    check('events_session_limit', sql`${t.sessionLimit} in ('time', 'retakes', 'free')`),
    check('events_session_minutes', sql`${t.sessionMinutes} between 1 and 30`),
    check('events_retakes', sql`${t.maxRetakes} between 0 and 5`),
    tenantPolicy(t.orgId),
    // Masa aktif hanya lewat app.activate_order() dan app.adjust_plan().
    pgPolicy('insert_free', {
      as: 'restrictive',
      for: 'insert',
      withCheck: sql`${t.tier} = 'free' and ${t.paidUntil} is null and ${t.planId} is null and ${t.maxDevices} = 1`,
    }),
  ],
);

export const booths = app.table(
  'booths',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    currentEventId: uuid('current_event_id'),
    name: text('name').notNull(),
    deviceTokenHash: bytea('device_token_hash').unique(),
    deviceTokenExpiresAt: time('device_token_expires_at'),
    lastSeenAt: time('last_seen_at'),
    health: jsonb('health').$type<Heartbeat>(),
    revokedAt: time('revoked_at'),
    createdAt: createdAt(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique().on(t.id, t.orgId),
    index().on(t.orgId, t.lastSeenAt),
    // Event yang sedang dijalankan harus event yang memang terhubung dengan booth ini.
    foreignKey({
      name: 'booths_current_event',
      columns: [t.currentEventId, t.id],
      foreignColumns: [eventBooths.eventId, eventBooths.boothId],
    }),
    tenantPolicy(t.orgId),
  ],
);

/** Riwayat hubungan booth dan event. Booth yang sudah pindah event tetap bisa mengirim sesi lama. */
export const eventBooths = app.table(
  'event_booths',
  {
    orgId: orgId(),
    eventId: uuid('event_id').notNull(),
    boothId: uuid('booth_id').notNull(),
    connectedAt: time('connected_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ columns: [t.eventId, t.boothId] }),
    index().on(t.boothId),
    foreignKey({
      name: 'event_booths_event',
      columns: [t.eventId, t.orgId],
      foreignColumns: [events.id, events.orgId],
    }),
    foreignKey({
      name: 'event_booths_booth',
      columns: [t.boothId, t.orgId],
      foreignColumns: [booths.id, booths.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

export const pairingCodes = app.table(
  'pairing_codes',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    eventId: uuid('event_id').notNull(),
    boothName: text('booth_name').notNull(),
    codeHash: bytea('code_hash').notNull().unique(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.eventId),
    foreignKey({
      name: 'pairing_codes_event',
      columns: [t.eventId, t.orgId],
      foreignColumns: [events.id, events.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

/** Pengajuan dan riwayat paket. Harga disalin, supaya riwayat tidak berubah saat harga diganti. */
export const orders = app.table(
  'orders',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    eventId: uuid('event_id').notNull(),
    planId: text('plan_id')
      .notNull()
      .references(() => plans.id),
    planName: text('plan_name').notNull(),
    price: integer('price').notNull(),
    days: integer('days').notNull(),
    devices: integer('devices').notNull(),
    status: text('status', { enum: ['requested', 'active', 'rejected'] })
      .notNull()
      .default('requested'),
    requestedBy: uuid('requested_by').notNull(),
    requestedAt: time('requested_at').notNull().defaultNow(),
    decidedBy: uuid('decided_by'),
    decidedAt: time('decided_at'),
    paymentReference: text('payment_reference'),
    note: text('note'),
    startsAt: time('starts_at'),
    endsAt: time('ends_at'),
  },
  (t) => [
    index().on(t.orgId, t.requestedAt.desc()),
    uniqueIndex('orders_one_open')
      .on(t.eventId)
      .where(sql`${t.status} = 'requested'`),
    index()
      .on(t.decidedAt)
      .where(sql`${t.status} = 'active'`),
    foreignKey({
      name: 'orders_event',
      columns: [t.eventId, t.orgId],
      foreignColumns: [events.id, events.orgId],
    }),
    check('orders_status', sql`${t.status} in ('requested', 'active', 'rejected')`),
    check('orders_decided', sql`(${t.status} = 'requested') = (${t.decidedAt} is null)`),
    check(
      'orders_active',
      sql`${t.status} <> 'active' or (${t.paymentReference} is not null and ${t.endsAt} is not null)`,
    ),
    tenantPolicy(t.orgId),
    pgPolicy('insert_request', {
      as: 'restrictive',
      for: 'insert',
      withCheck: sql`${t.status} = 'requested'`,
    }),
  ],
);

// ---- Template
/** Katalog bawaan untuk semua organisasi. Role API hanya boleh membaca. */
export const photoLayouts = app.table(
  'photo_layouts',
  {
    id: text('id').primaryKey(),
    version: integer('version').notNull(),
    name: text('name').notNull(),
    canvas: jsonb('canvas').$type<Canvas>().notNull(),
    slots: jsonb('slots').$type<Slot[]>().notNull(),
    sortOrder: integer('sort_order').notNull(),
  },
  () => [pgPolicy('read_all', { for: 'select', using: sql`true` })],
);

export const frames = app.table(
  'frames',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    name: text('name').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    status: text('status', { enum: ['uploading', 'ready'] })
      .notNull()
      .default('uploading'),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.id, t.orgId),
    index().on(t.orgId),
    check('frames_status', sql`${t.status} in ('uploading', 'ready')`),
    tenantPolicy(t.orgId),
  ],
);

export const templates = app.table(
  'templates',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    layoutId: text('layout_id')
      .notNull()
      .references(() => photoLayouts.id),
    frameId: uuid('frame_id'),
    name: text('name').notNull(),
    version: integer('version').notNull().default(1),
    texts: jsonb('texts').$type<TemplateText[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.id, t.orgId),
    index().on(t.orgId, t.createdAt),
    index().on(t.frameId),
    foreignKey({
      name: 'templates_frame',
      columns: [t.frameId, t.orgId],
      foreignColumns: [frames.id, frames.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

export const eventTemplates = app.table(
  'event_templates',
  {
    orgId: orgId(),
    eventId: uuid('event_id').notNull(),
    templateId: uuid('template_id').notNull(),
    sortOrder: integer('sort_order').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.templateId] }),
    index().on(t.templateId),
    foreignKey({
      name: 'event_templates_event',
      columns: [t.eventId, t.orgId],
      foreignColumns: [events.id, events.orgId],
    }),
    foreignKey({
      name: 'event_templates_template',
      columns: [t.templateId, t.orgId],
      foreignColumns: [templates.id, templates.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

// ---- Sesi dan galeri
export const photoSessions = app.table(
  'photo_sessions',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    eventId: uuid('event_id').notNull(),
    boothId: uuid('booth_id').notNull(),
    templateId: uuid('template_id').notNull(),
    templateVersion: integer('template_version').notNull(),
    status: text('status', { enum: ['uploading', 'ready', 'deleting', 'deleted'] })
      .notNull()
      .default('uploading'),
    consentVersion: text('consent_version').notNull(),
    galleryOptIn: boolean('gallery_opt_in').notNull(),
    capturedAt: time('captured_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.id, t.orgId),
    index().on(t.eventId, t.capturedAt.desc(), t.id.desc()),
    index()
      .on(t.expiresAt)
      .where(sql`${t.status} <> 'deleted'`),
    check(
      'photo_sessions_status',
      sql`${t.status} in ('uploading', 'ready', 'deleting', 'deleted')`,
    ),
    foreignKey({
      name: 'photo_sessions_event',
      columns: [t.eventId, t.orgId],
      foreignColumns: [events.id, events.orgId],
    }),
    foreignKey({
      name: 'photo_sessions_event_booth',
      columns: [t.eventId, t.boothId],
      foreignColumns: [eventBooths.eventId, eventBooths.boothId],
    }),
    foreignKey({
      name: 'photo_sessions_template',
      columns: [t.templateId, t.orgId],
      foreignColumns: [templates.id, templates.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

export const photos = app.table(
  'photos',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    sessionId: uuid('session_id').notNull(),
    kind: text('kind', { enum: ['raw', 'strip', 'web', 'thumb'] }).notNull(),
    slotIndex: integer('slot_index'),
    storageKey: text('storage_key').notNull().unique(),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    uploadedAt: time('uploaded_at'),
  },
  (t) => [
    unique().on(t.sessionId, t.kind, t.slotIndex).nullsNotDistinct(),
    check('photos_kind', sql`${t.kind} in ('raw', 'strip', 'web', 'thumb')`),
    check('photos_slot', sql`(${t.kind} = 'raw') = (${t.slotIndex} is not null)`),
    foreignKey({
      name: 'photos_session',
      columns: [t.sessionId, t.orgId],
      foreignColumns: [photoSessions.id, photoSessions.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

export const qrAccess = app.table(
  'qr_access',
  {
    tokenHash: bytea('token_hash').primaryKey(),
    orgId: orgId(),
    sessionId: uuid('session_id').notNull(),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
  },
  (t) => [
    index().on(t.sessionId),
    foreignKey({
      name: 'qr_access_session',
      columns: [t.sessionId, t.orgId],
      foreignColumns: [photoSessions.id, photoSessions.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

export const galleries = app.table(
  'galleries',
  {
    eventId: uuid('event_id').primaryKey(),
    orgId: orgId(),
    slug: text('slug').notNull().unique(),
    visibility: text('visibility', { enum: ['private', 'link', 'passcode'] })
      .notNull()
      .default('private'),
    passcodeHash: text('passcode_hash'),
  },
  (t) => [
    foreignKey({
      name: 'galleries_event',
      columns: [t.eventId, t.orgId],
      foreignColumns: [events.id, events.orgId],
    }),
    check('galleries_visibility', sql`${t.visibility} in ('private', 'link', 'passcode')`),
    check(
      'galleries_passcode',
      sql`${t.visibility} <> 'passcode' or ${t.passcodeHash} is not null`,
    ),
    tenantPolicy(t.orgId),
  ],
);

export const deletionRequests = app.table(
  'deletion_requests',
  {
    sessionId: uuid('session_id').primaryKey(),
    orgId: orgId(),
    requestedBy: text('requested_by', { enum: ['guest', 'operator', 'retention'] }).notNull(),
    reason: text('reason'),
    requestedAt: time('requested_at').notNull().defaultNow(),
    /** File dihapus dua kali: segera, lalu setelah semua alamat unggah pasti kedaluwarsa. */
    filesDeletedAt: time('files_deleted_at'),
    completedAt: time('completed_at'),
  },
  (t) => [
    index()
      .on(t.requestedAt)
      .where(sql`${t.completedAt} is null`),
    check('deletion_requests_by', sql`${t.requestedBy} in ('guest', 'operator', 'retention')`),
    foreignKey({
      name: 'deletion_requests_session',
      columns: [t.sessionId, t.orgId],
      foreignColumns: [photoSessions.id, photoSessions.orgId],
    }),
    tenantPolicy(t.orgId),
  ],
);

/** Role API boleh menambah dan membaca, tidak boleh mengubah atau menghapus. */
export const auditLogs = app.table(
  'audit_logs',
  {
    id: uuid('id').primaryKey(),
    orgId: orgId(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    targetId: uuid('target_id'),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.orgId, t.createdAt.desc()), tenantPolicy(t.orgId)],
);
