import { shapeBus, shapeSolar } from '../../supabase/functions/town-data/shape';

const energy = {
  summary: [
    { technology: 'solar', status: 'decommissioned', units: 16, net_kw: 12.9, units_missing_kw: 0 },
    { technology: 'solar', status: 'in_operation', units: 707, net_kw: 5629.095, units_missing_kw: 0 },
    { technology: 'storage', status: 'in_operation', units: 401, net_kw: 2499, units_missing_kw: 0 },
  ],
  cohorts: [
    { technology: 'solar', status: 'decommissioned', year: 2026, units: 1 },
    { technology: 'solar', status: 'in_operation', year: 2026, units: 119 },
    { technology: 'solar', status: 'in_operation', year: 2019, units: 15 },
    { technology: 'storage', status: 'in_operation', year: 2026, units: 99 },
  ],
  cohorts_truncated: false,
  provenance: { source_url: 'https://mastr.test', licence: 'DL-DE-BY-2.0' },
};
const dep = (time: string, trip: string, line = '8830') => ({
  feed_id: 'nv', trip_id: trip, departure_time: `${time}:00`, route_short_name: line,
});

it('takes solar totals from the summary and years from the cohorts, in operation only', () => {
  const s = shapeSolar(energy, '2026-12-30', 'MaStR');
  expect(s).toMatchObject({ units: 707, kw: 5629, storage_units: 401, new_this_year: 119, licence: 'DL-DE-BY-2.0' });
  expect(s?.by_year).toHaveLength(8);
  expect(s?.by_year[0]).toEqual({ year: 2019, units: 15 });
});

it('shows no solar card without solar units or with a cut year list', () => {
  expect(shapeSolar({ summary: [] }, '2026-12-30', 'x')).toBeNull();
  expect(shapeSolar({ ...energy, cohorts_truncated: true }, '2026-12-30', 'x')).toBeNull();
});

it('claims no last departure when the timetable was cut', () => {
  const b = shapeBus(
    { departures: [dep('01:08', 'a', 'RE1'), dep('07:06', 'b')], departures_total: 426, departures_truncated: true, truncated: false },
    '2026-12-30',
  );
  expect(b).toMatchObject({ first: '01:08', last: null, truncated: true, trips: 2, lines: ['8830', 'RE1'] });
  expect(b.note).toContain('426 Abfahrten');
  expect(b.note).toContain('01:08 Uhr');
});

it('keeps first and last departure of a complete timetable', () => {
  const b = shapeBus({ departures: [dep('05:00', 'a'), dep('05:10', 'a'), dep('22:15', 'b')], departures_total: 3 }, '2026-12-30');
  expect(b).toMatchObject({ first: '05:00', last: '22:15', truncated: false, trips: 2, note: 'Sollfahrplan, keine Echtzeit.' });
});
