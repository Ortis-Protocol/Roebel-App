/** "heute um 15:00", "morgen um 09:30", "Fr., 26. Dez. um 15:00". */
export function formatScheduleTime(date: Date, now: Date = new Date()): string {
  const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (dayDiff === 0) return `heute um ${time}`;
  if (dayDiff === 1) return `morgen um ${time}`;
  const day = date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day} um ${time}`;
}

/** Earliest time a post can be scheduled for: a few minutes ahead. */
export function minScheduleDate(now: Date = new Date()): Date {
  return new Date(now.getTime() + 5 * 60_000);
}

/** Default suggestion: the next full hour that is at least 30 minutes away. */
export function defaultScheduleDate(now: Date = new Date()): Date {
  const d = new Date(now.getTime() + 30 * 60_000);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}
