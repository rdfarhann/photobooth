import { Link, type LinkProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/** Satu angka penting. Tautannya membawa ke halaman yang menjelaskan angka itu. */
export function Figure({
  label,
  value,
  note,
  to,
}: {
  label: string;
  value: string;
  note?: string | undefined;
  to?: LinkProps['to'];
}) {
  return (
    <li className="figure">
      <span>{to ? <Link to={to}>{label}</Link> : label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </li>
  );
}

export const Figures = ({ children }: { children: ReactNode }) => (
  <ul className="figures">{children}</ul>
);

/** Diagram batang kecil. Nilainya selalu tertulis, jadi tidak bergantung pada tinggi batang. */
export function Bars({
  title,
  items,
  format = String,
}: {
  title: string;
  items: { label: string; value: number }[];
  format?: (value: number) => string;
}) {
  const top = Math.max(1, ...items.map((i) => i.value));
  return (
    <section className="paper stack">
      <h2>{title}</h2>
      <ol className="bars">
        {items.map((item) => (
          <li key={item.label}>
            <strong>{format(item.value)}</strong>
            <span
              className="bar"
              aria-hidden="true"
              style={{ height: `${(item.value / top) * 7}rem` }}
            />
            <span>{item.label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
