import { createRoute, z } from '@hono/zod-openapi';
import { createTemplateSchema, layoutSchema, savedTemplateSchema } from '@photobooth/contracts';
import { schema, withOrg, type Transaction, and, asc, eq, type SQL } from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { conflict, notFound } from '../http/errors';
import { operators } from '../http/access';
import { body, createRouter, errors, ok } from '../http/router';
import type { Storage } from '../storage/storage';

const { frames, photoLayouts, templates, eventTemplates } = schema;

const layoutColumns = {
  id: photoLayouts.id,
  version: photoLayouts.version,
  name: photoLayouts.name,
  canvas: photoLayouts.canvas,
  slots: photoLayouts.slots,
};
const templateColumns = {
  id: templates.id,
  name: templates.name,
  version: templates.version,
  texts: templates.texts,
  layout: layoutColumns,
  frame: { id: frames.id, storageKey: frames.storageKey },
};

interface FoundFrame {
  frame: { id: string; storageKey: string } | null;
}
/** Kunci penyimpanan tidak keluar dari server; yang dikirim hanya alamat sementaranya. */
export const withFrameUrls = <T extends FoundFrame>(storage: Storage, found: T[]) =>
  Promise.all(
    found.map(async ({ frame, ...rest }) => ({
      ...rest,
      frame: frame && { id: frame.id, url: await storage.downloadUrl(frame.storageKey) },
    })),
  );

const selectTemplates = (tx: Transaction, where: SQL | undefined) =>
  tx
    .select(templateColumns)
    .from(templates)
    .innerJoin(photoLayouts, eq(photoLayouts.id, templates.layoutId))
    .leftJoin(frames, eq(frames.id, templates.frameId))
    .where(where)
    .orderBy(asc(templates.createdAt), asc(templates.id));

export const eventTemplateList = (tx: Transaction, eventId: string) =>
  tx
    .select(templateColumns)
    .from(eventTemplates)
    .innerJoin(templates, eq(templates.id, eventTemplates.templateId))
    .innerJoin(photoLayouts, eq(photoLayouts.id, templates.layoutId))
    .leftJoin(frames, eq(frames.id, templates.frameId))
    .where(eq(eventTemplates.eventId, eventId))
    .orderBy(asc(eventTemplates.sortOrder));

const common = { tags: ['Template'] };

export const templateRoutes = createRouter()
  .openapi(
    createRoute({
      ...common,
      ...operators('owner', 'admin', 'staff'),
      method: 'get',
      path: '/v1/layouts',
      summary: 'Layout bawaan',
      responses: { 200: ok(z.array(layoutSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const { orgId } = c.var.operator;
      const layouts = await withOrg(c.var.db, orgId, (tx) =>
        tx.select(layoutColumns).from(photoLayouts).orderBy(asc(photoLayouts.sortOrder)),
      );
      return c.json(layouts, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      ...operators('owner', 'admin', 'staff'),
      method: 'get',
      path: '/v1/templates',
      summary: 'Template milik organisasi',
      responses: { 200: ok(z.array(savedTemplateSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const { orgId } = c.var.operator;
      const found = await withOrg(c.var.db, orgId, (tx) =>
        selectTemplates(tx, eq(templates.orgId, orgId)),
      );
      return c.json(await withFrameUrls(c.var.storage, found), 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      ...operators('owner', 'admin'),
      method: 'post',
      path: '/v1/templates',
      summary: 'Buat template dari layout',
      request: { body: body(createTemplateSchema) },
      responses: {
        201: ok(savedTemplateSchema, 'Template dibuat'),
        ...errors(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { orgId } = c.var.operator;
      const input = c.req.valid('json');
      const id = uuidv7();
      const template = await withOrg(c.var.db, orgId, async (tx) => {
        const [layout] = await tx
          .select({ id: photoLayouts.id, canvas: photoLayouts.canvas })
          .from(photoLayouts)
          .where(eq(photoLayouts.id, input.layoutId));
        if (!layout) throw notFound('Layout');
        if (input.frameId) {
          const [frame] = await tx
            .select({ width: frames.width, height: frames.height })
            .from(frames)
            .where(and(eq(frames.id, input.frameId), eq(frames.status, 'ready')));
          if (!frame) throw notFound('Frame');
          if (frame.width !== layout.canvas.width || frame.height !== layout.canvas.height) {
            throw conflict('FRAME_SIZE', 'Ukuran frame tidak cocok dengan susunan foto ini.');
          }
        }
        await tx.insert(templates).values({ ...input, id, orgId });
        const [created] = await selectTemplates(
          tx,
          and(eq(templates.orgId, orgId), eq(templates.id, id)),
        );
        if (!created) throw notFound('Template');
        return created;
      });
      const [presented] = await withFrameUrls(c.var.storage, [template]);
      if (!presented) throw notFound('Template');
      return c.json(presented, 201);
    },
  );
