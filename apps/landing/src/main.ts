import { builtinLayouts, defaultTexts, strip4, type Template } from '@photobooth/contracts';
import {
  drawTemplate,
  FILTER_IDS,
  FRAME_IDS,
  scaledSize,
  slotToPixels,
  type FilterId,
  type FrameId,
} from '@photobooth/imaging';
import samples from './assets/contoh-strip.svg';
import { WHATSAPP } from './contact';

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} tidak ada`);
  return element as T;
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const FRAME_NAMES: Record<FrameId, string> = {
  polos: 'Polos',
  tirai: 'Tirai',
  enamel: 'Enamel',
  film: 'Rol film',
};
const FILTER_NAMES: Record<FilterId, string> = {
  warna: 'Warna',
  'hitam-putih': 'Hitam putih',
  sepia: 'Sepia',
  kontras: 'Kontras',
  hangat: 'Hangat',
  pudar: 'Pudar',
};

const look: { frame: FrameId; filter: FilterId } = { frame: 'tirai', filter: 'hitam-putih' };
const nameInput = $<HTMLInputElement>('event-name');
let poses: ImageBitmap[] = [];

/** Strip digambar oleh mesin yang sama dengan booth, jadi contohnya bukan tiruan. */
function paint(
  canvas: HTMLCanvasElement,
  template: Template,
  scale: number,
  style: { frame: FrameId; filter: FilterId },
) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || poses.length === 0) return;
  const { width, height } = scaledSize(template.canvas, scale);
  canvas.width = width;
  canvas.height = height;
  const photos = template.slots
    .map((_, i) => poses[i % poses.length])
    .filter((p) => p !== undefined);
  const variables = {
    'event.name': nameInput.value.trim() || 'Nama event Anda',
    'event.date': new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date()),
  };
  drawTemplate(ctx, template, photos, { ...style, variables }, scale);
}

const wall: { canvas: HTMLCanvasElement; template: Template; frame: FrameId; filter: FilterId }[] =
  (
    [
      ['strip-4', 'polos', 'warna'],
      ['kartu-4', 'film', 'kontras'],
      ['strip-3', 'enamel', 'pudar'],
      ['kartu-1', 'tirai', 'hangat'],
    ] as const
  ).map(([layoutId, frame, filter]) => {
    const figure = document.createElement('figure');
    const canvas = document.createElement('canvas');
    const caption = document.createElement('figcaption');
    caption.textContent = `${FRAME_NAMES[frame]}, ${FILTER_NAMES[filter].toLowerCase()}`;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Contoh frame ${FRAME_NAMES[frame]}`);
    figure.dataset.layout = layoutId;
    figure.append(canvas, caption);
    $('wall').append(figure);
    const layout = builtinLayouts.find((l) => l.id === layoutId);
    const template = layout ? { ...layout, texts: defaultTexts(layoutId) } : strip4;
    return { canvas, template, frame, filter };
  });

const paintStrip = () => {
  paint($<HTMLCanvasElement>('strip'), strip4, 0.75, look);
};
const paintAll = () => {
  paintStrip();
  for (const item of wall) paint(item.canvas, item.template, 0.5, item);
};

function choices<T extends string>(
  id: string,
  ids: readonly T[],
  names: Record<T, string>,
  selected: T,
  choose: (value: T) => void,
) {
  for (const value of ids) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    const text = document.createElement('span');
    input.type = 'radio';
    input.name = id;
    input.id = `${id}-${value}`;
    input.checked = value === selected;
    input.addEventListener('change', () => {
      choose(value);
      paintStrip();
    });
    text.textContent = names[value];
    label.append(input, text);
    $(id).append(label);
  }
}
choices('frames', FRAME_IDS, FRAME_NAMES, look.frame, (v) => (look.frame = v));
choices('filters', FILTER_IDS, FILTER_NAMES, look.filter, (v) => (look.filter = v));
nameInput.addEventListener('input', paintAll);

// ---- Sesi contoh
const machine = document.querySelector<HTMLElement>('.machine');
const count = $('count');
const start = $<HTMLButtonElement>('start');

function showPose(index: number) {
  const pose = poses[index];
  const canvas = $<HTMLCanvasElement>('pose');
  if (pose) canvas.getContext('2d')?.drawImage(pose, 0, 0, canvas.width, canvas.height);
}

async function session() {
  if (!machine || machine.dataset.state === 'running') return;
  machine.dataset.state = 'running';
  $('status').textContent = 'Sesi contoh dimulai';
  if (!calm.matches) {
    showPose(0);
    await wait(900);
    for (let shot = 0; shot < 4; shot++) {
      for (const n of shot === 0 ? [3, 2, 1] : [1]) {
        count.textContent = String(n);
        await wait(520);
      }
      count.textContent = '';
      $('flash').animate([{ opacity: 1 }, { opacity: 0 }], 380);
      await wait(260);
      if (shot < 3) showPose(shot + 1);
      await wait(320);
    }
  }
  machine.dataset.state = 'done';
  start.textContent = 'Foto lagi';
  $('status').textContent = 'Strip contoh selesai. Ubah nama event, frame, atau warnanya.';
}
start.addEventListener('click', () => void session());

// ---- Formulir
const send = $<HTMLAnchorElement>('send');
const form = $<HTMLFormElement>('join');
const value = (id: string) => $<HTMLInputElement | HTMLSelectElement>(id).value.trim();
function message() {
  const text = [
    'Halo sawostudio, saya mau ikut uji coba.',
    `Nama/usaha: ${value('name')}`,
    `Kota: ${value('city')}`,
    `Jumlah booth: ${value('booths')}`,
    `Event per bulan: ${value('events')}`,
  ].join('\n');
  send.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;
}
form.addEventListener('input', message);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  send.click();
});
send.addEventListener('click', (e) => {
  if (!form.reportValidity()) e.preventDefault();
});
message();

// ---- Gambar contoh
async function load() {
  const image = new Image(strip4.canvas.width, strip4.canvas.height);
  image.src = samples;
  await image.decode();
  poses = await Promise.all(
    strip4.slots.map((slot) => {
      const { x, y, w, h } = slotToPixels(slot, strip4.canvas);
      return createImageBitmap(image, x, y, w, h, { resizeWidth: 1080, resizeQuality: 'high' });
    }),
  );
  showPose(0);
  await Promise.allSettled([
    document.fonts.load('40px "Bowlby One"'),
    document.fonts.load('600 40px "Hanken Grotesk Variable"'),
  ]);
  paintAll();
}
void load();
