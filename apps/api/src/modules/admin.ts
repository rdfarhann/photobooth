import { createRoute, z } from '@hono/zod-openapi';
import {
  activateOrderSchema,
  adjustPlanSchema,
  adminOrderSchema,
  adminSummarySchema,
  customerDetailSchema,
  customerSchema,
  planSchema,
  rejectOrderSchema,
  suspensionSchema,
  updatePlanSchema,
} from '@photobooth/contracts';
import {
  activateOrder,
  adjustPlan,
  adminCustomer,
  adminCustomers,
  adminOrders,
  adminSummary,
  eq,
  isPlatformAdmin,
  rejectOrder,
  savePlan,
  schema,
  setSuspension,
  withoutOrg,
  type AdminResult,
  type Database,
  type Transaction,
} from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { platformAdmins } from '../http/access';
import { ApiError, conflict, forbidden, notFound } from '../http/errors';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { presentPlan } from './plans';

const common = { tags: ['Pemilik'], ...platformAdmins };
const done = { 204: { description: 'Tersimpan' }, ...errors(400, 401, 403, 404, 409, 422) };

/** Database memeriksa sendiri bahwa pelakunya pemilik sawostudio. */
function assertDone(result: AdminResult, what: string) {
  if (result === 'forbidden') throw forbidden();
  if (result === 'not_found') throw notFound(what);
  if (result === 'already_decided') {
    throw conflict('ORDER_DECIDED', 'Pengajuan ini sudah diputuskan. Muat ulang halamannya.');
  }
  if (result === 'wrong_plan') {
    throw conflict('WRONG_PLAN', 'Paket ini tidak cocok untuk jenis booth atau event tersebut.');
  }
  if (result === 'invalid_period') {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Akhir masa aktif harus setelah awalnya.');
  }
}

async function read<T>(
  db: Database,
  userId: string,
  what: string,
  run: (tx: Transaction) => Promise<T | null>,
): Promise<T> {
  return withoutOrg(db, async (tx) => {
    if (!(await isPlatformAdmin(tx, userId))) throw forbidden();
    const data = await run(tx);
    if (data === null) throw notFound(what);
    return data;
  });
}

export const adminRoutes = createRouter()
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/admin/summary',
      summary: 'Angka untuk halaman depan pemilik',
      responses: { 200: ok(adminSummarySchema), ...errors(401, 403, 404) },
    }),
    async (c) => {
      const { userId } = c.var.user;
      return c.json(
        await read(c.var.db, userId, 'Ringkasan', (tx) => adminSummary(tx, userId)),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/admin/orders',
      summary: 'Pengajuan paket: yang menunggu di atas, lalu riwayatnya',
      responses: { 200: ok(z.array(adminOrderSchema)), ...errors(401, 403, 404) },
    }),
    async (c) => {
      const { userId } = c.var.user;
      return c.json(
        await read(c.var.db, userId, 'Pesanan', (tx) => adminOrders(tx, userId, false)),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/admin/orders/{id}/activation',
      summary: 'Aktifkan paket setelah pembayaran dicek',
      request: { params: idParam, body: body(activateOrderSchema) },
      responses: done,
    }),
    async (c) => {
      const { paymentReference: reference } = c.req.valid('json');
      const input = {
        orderId: c.req.valid('param').id,
        adminId: c.var.user.userId,
        reference,
        auditId: uuidv7(),
      };
      assertDone(await withoutOrg(c.var.db, (tx) => activateOrder(tx, input)), 'Pengajuan');
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/admin/orders/{id}/rejection',
      summary: 'Tolak pengajuan. Alasannya terlihat oleh penyewa',
      request: { params: idParam, body: body(rejectOrderSchema) },
      responses: done,
    }),
    async (c) => {
      const input = {
        orderId: c.req.valid('param').id,
        adminId: c.var.user.userId,
        reason: c.req.valid('json').reason,
        auditId: uuidv7(),
      };
      assertDone(await withoutOrg(c.var.db, (tx) => rejectOrder(tx, input)), 'Pengajuan');
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/admin/customers',
      summary: 'Penyewa, terbaru lebih dulu',
      request: { query: z.object({ search: z.string().trim().max(80).default('') }) },
      responses: { 200: ok(z.array(customerSchema)), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { userId } = c.var.user;
      const { search } = c.req.valid('query');
      return c.json(
        await read(c.var.db, userId, 'Pelanggan', (tx) => adminCustomers(tx, userId, search)),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/admin/customers/{id}',
      summary: 'Satu penyewa beserta paket dan riwayatnya, tanpa foto tamu',
      request: { params: idParam },
      responses: { 200: ok(customerDetailSchema), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { userId } = c.var.user;
      const { id } = c.req.valid('param');
      return c.json(
        await read(c.var.db, userId, 'Pelanggan', (tx) => adminCustomer(tx, userId, id)),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'put',
      path: '/v1/admin/customers/{id}/suspension',
      summary: 'Hentikan sementara atau lanjutkan usaha penyewa',
      request: { params: idParam, body: body(suspensionSchema) },
      responses: done,
    }),
    async (c) => {
      const input = {
        ...c.req.valid('json'),
        orgId: c.req.valid('param').id,
        adminId: c.var.user.userId,
        auditId: uuidv7(),
      };
      assertDone(await withoutOrg(c.var.db, (tx) => setSuspension(tx, input)), 'Pelanggan');
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'put',
      path: '/v1/admin/events/{id}/plan',
      summary: 'Atur masa aktif secara langsung, misalnya bonus hari atau acara diundur',
      request: { params: idParam, body: body(adjustPlanSchema) },
      responses: done,
    }),
    async (c) => {
      const { planId, endsAt, devices, eventStartsAt, reason } = c.req.valid('json');
      const input = {
        eventId: c.req.valid('param').id,
        adminId: c.var.user.userId,
        planId,
        until: endsAt,
        devices,
        eventStartsAt: eventStartsAt ?? null,
        reason,
        auditId: uuidv7(),
      };
      assertDone(await withoutOrg(c.var.db, (tx) => adjustPlan(tx, input)), 'Event');
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'put',
      path: '/v1/admin/plans/{id}',
      summary: 'Ubah harga dan batas paket. Paket yang sudah aktif tidak berubah',
      request: {
        params: z.object({ id: z.string().min(1).max(40) }),
        body: body(updatePlanSchema),
      },
      responses: { 200: ok(planSchema), ...errors(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const planId = c.req.valid('param').id;
      const input = { ...c.req.valid('json'), planId, adminId: c.var.user.userId };
      const saved = await withoutOrg(c.var.db, async (tx) => {
        assertDone(await savePlan(tx, input), 'Paket');
        const [plan] = await tx.select().from(schema.plans).where(eq(schema.plans.id, planId));
        if (!plan) throw notFound('Paket');
        return presentPlan(plan);
      });
      return c.json(saved, 200);
    },
  );
