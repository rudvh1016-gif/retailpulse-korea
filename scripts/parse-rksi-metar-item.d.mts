export interface RksiMeasurement {
  value: number;
  unit: string;
  path: string;
  qualifier?: 'ABOVE' | 'BELOW';
}
export interface RksiObservation {
  station: 'RKSI';
  reportType: 'METAR' | 'SPECI';
  condition?: 'rain'|'snow'|'mixed'|'clear'|'cloudy';
  observedAt: string;
  measurements: Record<string, RksiMeasurement>;
  measurementScope: 'GROUND_OBSERVATION';
  turbulenceRisk: 'NOT_INFERRED';
}
export function inspectRksiMetarItem(item: unknown, index?: number): {
  observation?: RksiObservation;
  observationLayout?: string;
  reason?: string;
};
