// Drawn for the Lab, with one weight of line.
const P = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
export const icons = {
  search: <P d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.3 15.3 20 20" />,
  library: <P d="M4 20V5h4v15M8 20V8h4v12M12.6 6.9l3.8-1.1L20.4 19l-3.8 1.1ZM3 20h10" />,
  tray: <P d="M3 14l2.2 5.5h13.6L21 14M8 4.5l8 1.6-1.3 7.4-8-1.6Z" />,
  bench: <P d="M3 9h18M5 9v11M19 9v11M7 5.5h4V9M14 9l1.5-4.5L18.5 9" />,
  settings: <P d="M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8v4.4M9 13.8v4.4" />,
  light: <P d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 4.5v4M4.8 8.8l2.5 2.6M19.2 8.8l-2.5 2.6" />,
};
