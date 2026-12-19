import type {ReactNode} from 'react';
import './airport-focus-preview.css';
import './airport-mobile-country-copy.css';
import './airport-focus-cards.css';

// One owner for the route styles keeps CSS-only chunks out of JS preloads.
export function AirportFocusShell({children,preview=false}:{children:ReactNode;preview?:boolean}) {
  return <div className={preview?'airport-focus-shell':'airport-focus-shell airport-focus-operating'}>{children}</div>;
}
