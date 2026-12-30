import { createRoute } from '@hono/zod-openapi';
import { createFrameSchema, frameSchema, uploadSchema } from '@photobooth/contracts';
import { eq, schema, withOrg } from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { operators } from '../http/access';
import { ApiError, conflict, notFound } from '../http/errors';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { pngSize, type Storage } from '../storage/storage';

const { frames, photoLayouts } = schema;

const presentFrame = async (storage: Storage, f: typeof frames.$inferSelect) => ({
  id: f.id,
  name: f.name,
  width: f.width,
  height: f.height,
  url: await storage.downloadUrl(f.storageKey),
});

const tags = ['Template'];

export const frameRoutes = createRouter()
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'post',
      path: '/v1/frames',
      summary: 'Siapkan unggahan frame PNG',
      request: { body: body(createFrameSchema) },
      responses: {
        201: ok(uploadSchema, 'Kirim filenya ke alamat ini, lalu panggil complete'),
        ...errors(400, 401, 403, 404, 422),
      },
    }),
    async (c) => {
      const { db, storage, operator } = c.var;
      const { name, layoutId, bytes } = c.req.valid('json');
      const id = uuidv7();
      // Di luar folder org/, karena bucket menghapus isi folder itu setelah 100 hari.
      const storageKey = `assets/${operator.orgId}/${id}.png`;
      await withOrg(db, operator.orgId, async (tx) => {
        const [layout] = await tx
          .select({ canvas: photoLayouts.canvas })
          .from(photoLayouts)
          .where(eq(photoLayouts.id, layoutId));
        if (!layout) throw notFound('Layout');
        const { width, height } = layout.canvas;
        await tx
          .insert(frames)
          .values({ id, orgId: operator.orgId, name, storageKey, width, height });
      });
      const upload = await storage.uploadUrl(storageKey, { contentType: 'image/png', bytes });
      return c.json({ id, ...upload }, 201);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'post',
      path: '/v1/frames/{id}/complete',
      summary: 'Periksa frame yang sudah dikirim',
      request: { params: idParam },
      responses: { 200: ok(frameSchema), ...errors(401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { db, storage, operator } = c.var;
      const { id } = c.req.valid('param');
      const [frame] = await withOrg(db, operator.orgId, (tx) =>
        tx.select().from(frames).where(eq(frames.id, id)),
      );
      if (!frame) throw notFound('Frame');
      const file = await storage.inspect(frame.storageKey);
      if (!file) throw conflict('FILE_MISSING', 'File frame belum diterima. Coba kirim lagi.');
      const size = pngSize(file.head);
      if (size?.width !== frame.width || size.height !== frame.height) {
        await storage.remove(frame.storageKey);
        throw new ApiError(
          422,
          'WRONG_FRAME',
          `Frame harus PNG berukuran ${frame.width} × ${frame.height} piksel.`,
        );
      }
      await withOrg(db, operator.orgId, (tx) =>
        tx.update(frames).set({ status: 'ready' }).where(eq(frames.id, id)),
      );
      return c.json(await presentFrame(storage, frame), 200);
    },
  );
