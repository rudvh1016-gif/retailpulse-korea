/** Original KORETAIL glyphs on a 24px grid. Labels are supplied by the links. */
const glyphs: Record<string, string> = {
  now:'M3 20h18M2 12l2-1 3 1 4-1.8-5-5 2-.8L16 8l3.4-1.4c2.9-1.2 3.4 1.4 1 2.6L7 15H4Z',
  arrivals:'M3 20h18M2 6l2 .6 2 3 4 1 1-7 2 .6 1.6 7.5 4.7 1.4c3 .9 2.8 3.5-.2 2.9L5 12l-2-1Z',
  flights:'M3 4h18v14H3zM8 21h8M12 18v3M6 9h2m4 0h6M6 13h2m4 0h6',
  history:'M3 11a9 9 0 1 1 1.8 6.5M3 5v6h5m4-4v5l3 2',
  notice:'M3 10v5h4l12 4V5L7 10Zm4 0v5l2 5h3l-1-4m11-6v4',
  about:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 11v6m0-10v.3',
  'airport-glance': 'M3 10 10.6 3.5a2.1 2.1 0 0 1 2.8 0L21 10v9a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2Z',
  airport: 'M12 2v3M3 5h18l-2.4 7H5.4Zm5.5 7L7 21m8.5-9 1.5 9M4 21h16M12 5v7',
  'where-to': 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5a14 14 0 0 0 0 19 14 14 0 0 0 0-19Z',
  today: 'M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3H8Zm.5 10 2.4 2.4 4.8-5',
  consumption: 'M4 20V9m8 11V4m8 16v-6',
  business: 'M3 10h18l-2-6H5ZM5 10v10h14V10m-9 10v-5h4v5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

export function NavigationIcon({ name }: { name: string }) {
  return <svg className="navigation-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={glyphs[name] ?? glyphs.more} fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.7 : 1.9}
      strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
