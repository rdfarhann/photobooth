import type { Template } from '@photobooth/contracts';
import {
  DEFAULT_CROP,
  MAX_ZOOM,
  panCrop,
  zoomCrop,
  type Crop,
  type FilterId,
} from '@photobooth/imaging';
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { PreviewCanvas } from '../edit/PreviewCanvas';
import { useTexts } from '../lang';

/** Template berisi satu slot saja, dengan bentuk yang sama seperti di hasil. */
export function singlePhoto(template: Template, index: number): Template {
  const { canvas, slots } = template;
  const slot = slots[index] ?? { x: 0, y: 0, w: 1, h: 1 };
  const width = Math.round(slot.w * canvas.width);
  const height = Math.round(slot.h * canvas.height);
  return {
    ...template,
    canvas: { ...canvas, width, height },
    slots: [{ x: 0, y: 0, w: 1, h: 1 }],
    texts: [],
  };
}

const STEP = 0.04;
const ARROWS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
};
type Point = Record<'x' | 'y', number>;

interface Props {
  template: Template;
  index: number;
  bitmap: ImageBitmap | undefined;
  filter: FilterId;
  crop: Crop | undefined;
  /** `undefined` mengembalikan foto ke posisi awal. */
  onChange: (crop: Crop | undefined) => void;
}

export function AdjustPhoto({ template, index, bitmap, filter, crop, onChange }: Props) {
  const t = useTexts();
  const single = useMemo(() => singlePhoto(template, index), [template, index]);
  const bitmaps = useMemo(() => (bitmap ? [bitmap] : []), [bitmap]);
  const look = useMemo(() => ({ filter, crops: [crop] }), [filter, crop]);
  const fingers = useRef(new Map<number, Point>());
  /** Beberapa gerakan bisa datang sebelum layar digambar ulang. */
  const latest = useRef(DEFAULT_CROP);
  const current = crop ?? DEFAULT_CROP;
  const target = { w: single.canvas.width, h: single.canvas.height };

  const pan = (from: Crop, dx: number, dy: number) =>
    bitmap ? panCrop(bitmap, target, from, dx, dy) : from;
  const zoom = (from: Crop, value: number) =>
    bitmap ? zoomCrop(bitmap, target, from, value) : from;

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (fingers.current.size === 0) latest.current = current;
    if (fingers.current.size === 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const old = fingers.current.get(e.pointerId);
    if (!old) return;
    const { width, height } = e.currentTarget.getBoundingClientRect();
    const now = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    // Dua jari: titik tengahnya bergerak separuh, dan jaraknya menentukan zoom.
    const share = other ? 0.5 : 1;
    let next = pan(
      latest.current,
      ((now.x - old.x) / width) * share,
      ((now.y - old.y) / height) * share,
    );
    if (other) {
      const gap = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      next = zoom(next, (next.zoom * gap(now)) / gap(old));
    }
    fingers.current.set(e.pointerId, now);
    latest.current = next;
    onChange(next);
  };
  const release = (e: PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId);
  };
  const nudge = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = ARROWS[e.key];
    if (!by) return;
    e.preventDefault();
    onChange(pan(current, ...by));
  };

  return (
    <section className="adjust">
      <h1>{t.adjustPhoto(index + 1)}</h1>
      <div
        className="adjust-photo"
        role="application"
        tabIndex={0}
        aria-label={t.adjustArea}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={nudge}
        onWheel={(e) => {
          onChange(zoom(current, current.zoom * Math.exp(-e.deltaY / 600)));
        }}
      >
        <PreviewCanvas
          template={single}
          bitmaps={bitmaps}
          look={look}
          box={{ width: 32, height: 21 }}
        />
      </div>
      <p>{t.adjustHelp(template.slots.length > 1)}</p>
      <div className="adjust-zoom">
        <label>
          <span>{t.zoom}</span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={current.zoom}
            aria-valuetext={`${Math.round(current.zoom * 100)}%`}
            onChange={(e) => {
              onChange(zoom(current, Number(e.target.value)));
            }}
          />
        </label>
        <button
          type="button"
          className="button quiet small"
          disabled={!crop}
          onClick={() => {
            onChange(undefined);
          }}
        >
          {t.adjustReset}
        </button>
      </div>
    </section>
  );
}
