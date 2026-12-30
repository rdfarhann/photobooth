import type { ReactNode } from 'react';

export const longDate = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(iso));

export function Frame({
  title,
  wide = false,
  children,
}: {
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <header className="sign">sawostudio</header>
      <main data-wide={wide}>
        <h1>{title}</h1>
        {children}
      </main>
    </>
  );
}
