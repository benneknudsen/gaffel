// Shared server-page helpers for the durable live week routes (#26):
// explicit ?aar=&uge= ISO week parsing with the current Danish ISO week as
// default, plus query-string builders that keep the household and week
// explicit across navigation and lock redirects.

import { currentIsoWeek, isValidIsoWeek } from './live-plan';

export function paramValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function parseLiveWeekParams(
  sp: Record<string, string | string[] | undefined>,
  now: Date = new Date(),
): { year: number; week: number; explicit: boolean } {
  const current = currentIsoWeek(now);
  const yearRaw = paramValue(sp.aar).trim();
  const weekRaw = paramValue(sp.uge).trim();
  if (/^\d{4}$/.test(yearRaw) && /^\d{1,2}$/.test(weekRaw)) {
    const year = Number(yearRaw);
    const week = Number(weekRaw);
    if (isValidIsoWeek(year, week)) return { year, week, explicit: true };
  }
  return { year: current.year, week: current.week, explicit: false };
}

export function liveWeekQuery(householdId: string, year: number, week: number): string {
  const params = new URLSearchParams();
  params.set('husstand', householdId);
  params.set('aar', String(year));
  params.set('uge', String(week));
  return params.toString();
}
