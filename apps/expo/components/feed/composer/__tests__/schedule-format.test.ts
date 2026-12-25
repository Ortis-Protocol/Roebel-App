import { defaultScheduleDate, formatScheduleTime, minScheduleDate } from '../schedule-format';

describe('schedule-format', () => {
  const now = new Date(2026, 11, 25, 14, 40);

  it('names today and tomorrow', () => {
    expect(formatScheduleTime(new Date(2026, 11, 25, 15, 0), now)).toBe('heute um 15:00');
    expect(formatScheduleTime(new Date(2026, 11, 26, 9, 30), now)).toBe('morgen um 09:30');
  });

  it('writes the date for later days', () => {
    const text = formatScheduleTime(new Date(2026, 11, 30, 18, 5), now);
    expect(text).toContain('30.');
    expect(text).toContain('um 18:05');
  });

  it('suggests a full hour at least 30 minutes away', () => {
    const d = defaultScheduleDate(now);
    expect(d.getMinutes()).toBe(0);
    expect(d.getTime() - now.getTime()).toBeGreaterThanOrEqual(30 * 60_000);
  });

  it('keeps five minutes of lead time', () => {
    expect(minScheduleDate(now).getTime() - now.getTime()).toBe(5 * 60_000);
  });
});
