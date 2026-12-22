import { createRoute, z } from '@hono/zod-openapi';
import { createTemplateSchema, layoutSchema, savedTemplateSchema } from '@photobooth/contracts';
import { schema, withOrg, type Transaction, and, asc, eq, type SQL } from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { notFound } from '../http/errors';
import { requireOperator } from '../http/identity';
import { body, createRouter, errors, ok, operatorAuth } from '../http/router';

const { photoLayouts, templates, eventTemplates } = schema;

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
};

const selectTemplates = (tx: Transaction, where: SQL | undefined) =>
  tx
    .select(templateColumns)
    .from(templates)
    .innerJoin(photoLayouts, eq(photoLayouts.id, templates.layoutId))
    .where(where)
    .orderBy(asc(templates.createdAt), asc(templates.id));

export const eventTemplateList = (tx: Transaction, eventId: string) =>
  tx
    .select(templateColumns)
    .from(eventTemplates)
    .innerJoin(templates, eq(templates.id, eventTemplates.templateId))
    .innerJoin(photoLayouts, eq(photoLayouts.id, templates.layoutId))
    .where(eq(eventTemplates.eventId, eventId))
    .orderBy(asc(eventTemplates.sortOrder));

const common = { tags: ['Template'], security: operatorAuth };

export const templateRoutes = createRouter()
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/layouts',
      summary: 'Layout bawaan',
      responses: { 200: ok(z.array(layoutSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin', 'staff');
      const layouts = await withOrg(c.var.db, orgId, (tx) =>
        tx.select(layoutColumns).from(photoLayouts).orderBy(asc(photoLayouts.sortOrder)),
      );
      return c.json(layouts, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/templates',
      summary: 'Template milik organisasi',
      responses: { 200: ok(z.array(savedTemplateSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin', 'staff');
      const found = await withOrg(c.var.db, orgId, (tx) =>
        selectTemplates(tx, eq(templates.orgId, orgId)),
      );
      return c.json(found, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/templates',
      summary: 'Buat template dari layout',
      request: { body: body(createTemplateSchema) },
      responses: {
        201: ok(savedTemplateSchema, 'Template dibuat'),
        ...errors(400, 401, 403, 404, 422),
      },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin');
      const input = c.req.valid('json');
      const id = uuidv7();
      const template = await withOrg(c.var.db, orgId, async (tx) => {
        const [layout] = await tx
          .select({ id: photoLayouts.id })
          .from(photoLayouts)
          .where(eq(photoLayouts.id, input.layoutId));
        if (!layout) throw notFound('Layout');
        await tx.insert(templates).values({ ...input, id, orgId });
        const [created] = await selectTemplates(
          tx,
          and(eq(templates.orgId, orgId), eq(templates.id, id)),
        );
        if (!created) throw notFound('Template');
        return created;
      });
      return c.json(template, 201);
    },
  );
