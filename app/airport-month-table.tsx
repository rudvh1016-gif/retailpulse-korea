import type {ReactNode} from 'react';
import './airport-monthly-flights.css';

export function AirportMonthTable({children,zones=false}:{children:ReactNode;zones?:boolean}) {
  return <div className="airport-month-table" data-testid={zones?'airport-month-zones':undefined}>{children}</div>;
}
