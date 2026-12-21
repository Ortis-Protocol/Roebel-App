import { localDateTimeToIso } from '../org-space';

describe('localDateTimeToIso', () => {
  it('reads German date and time as local time', () => {
    const iso = localDateTimeToIso('15.01.2027', '18:30');
    expect(iso).not.toBeNull();
    const d = new Date(iso as string);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 0, 15, 18, 30]);
  });
  it('defaults the time to midnight and refuses impossible dates', () => {
    expect(localDateTimeToIso('15.01.2027', '')).not.toBeNull();
    expect(localDateTimeToIso('31.02.2027', '10:00')).toBeNull();
    expect(localDateTimeToIso('15.01.2027', '25:00')).toBeNull();
    expect(localDateTimeToIso('2027-01-15', '10:00')).toBeNull();
  });
});
