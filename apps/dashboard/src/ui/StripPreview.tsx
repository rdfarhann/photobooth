import type { Layout, TemplateText } from '@photobooth/contracts';

const TONES = ['#a9cdbd', '#e8c9a0', '#c98f8a', '#9db8c9', '#d6c1d9', '#b9c79a'];

interface Props {
  layout: Layout;
  texts: TemplateText[];
  eventName: string;
  eventDate: string;
  frameUrl?: string | undefined;
}

/** Digambar dari data yang sama dengan komposisi foto, jadi susunannya persis hasil cetak. Nama templatenya selalu tertulis di samping. */
export function StripPreview({ layout, texts, eventName, eventDate, frameUrl }: Props) {
  const { width, height, background } = layout.canvas;
  const fill = (value: string) =>
    value
      .replace(/\{\{\s*event\.name\s*\}\}/g, eventName)
      .replace(/\{\{\s*event\.date\s*\}\}/g, eventDate);
  return (
    <svg className="strip-preview" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <rect width={width} height={height} fill={background} />
      {layout.slots.map((slot, i) => {
        const w = slot.w * width;
        const h = slot.h * height;
        return (
          <svg key={i} x={slot.x * width} y={slot.y * height} width={w} height={h}>
            <rect width="100%" height="100%" fill={TONES[i % TONES.length]} />
            <g fill="#17352f" opacity="0.55">
              <circle cx={w / 2} cy={h * 0.44} r={h * 0.18} />
              <ellipse cx={w / 2} cy={h * 1.02} rx={h * 0.4} ry={h * 0.34} />
            </g>
          </svg>
        );
      })}
      {frameUrl && (
        <image href={frameUrl} width={width} height={height} preserveAspectRatio="none" />
      )}
      {texts.map((text, i) => {
        const value = fill(text.value);
        const max = width * 0.9;
        // Teks panjang dirapatkan, sama seperti batas lebar di kanvas.
        const wide = value.length * text.size * (text.font === 'display' ? 0.72 : 0.54) > max;
        return (
          <text
            key={i}
            x={text.x * width}
            y={text.y * height}
            fontSize={text.size}
            fill={text.color}
            textAnchor="middle"
            dominantBaseline="middle"
            fontFamily={text.font === 'display' ? 'var(--display)' : 'var(--body)'}
            fontWeight={text.font === 'display' ? 400 : 600}
            {...(wide ? { textLength: max, lengthAdjust: 'spacingAndGlyphs' } : {})}
          >
            {value}
          </text>
        );
      })}
    </svg>
  );
}
