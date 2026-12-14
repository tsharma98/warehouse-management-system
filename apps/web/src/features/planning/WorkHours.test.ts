import { expect, it } from 'vitest';
import { workHours } from './WorkHours';

it('splits hours into recorded and forecast work, and keeps missing inputs unknown', () => {
  expect(workHours({ knownWorkload: '60', rate: '30.0000', forecastWorkload: '150' })).toEqual({ known: 2, forecast: 5 });
  expect(workHours({ knownWorkload: '60', rate: '30.0000', forecastWorkload: null })).toEqual({ known: 2, forecast: null });
  expect(workHours({ knownWorkload: '60', rate: null, forecastWorkload: '5' })).toEqual({ known: null, forecast: null });
});
