import type {BestTimeWindow} from '../api/client';
import {ACTIVITIES, type ActivityId} from '../styles/tokens';

export type CalendarRecurrence = 'once' | 'daily_5' | 'weekly_4';

export interface CleanWindowEventInput {
  locality: string;
  activity: ActivityId;
  window: BestTimeWindow;
  recurrence: CalendarRecurrence;
  memberName?: string;
}

function formatUtcIcsStamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    const now = new Date();
    return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }
  return dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function getActivityLabel(activity: ActivityId): string {
  return ACTIVITIES.find((a) => a.id === activity)?.label ?? 'Outdoor Activity';
}

function buildEventSummary(input: CleanWindowEventInput): string {
  const actLabel = getActivityLabel(input.activity);
  const who = input.memberName ? `${input.memberName} · ` : '';
  return `AirSense Clean Window: ${who}${actLabel} (${input.locality})`;
}

function buildEventDescription(input: CleanWindowEventInput): string {
  return [
    `Cleanest 60-minute air quality window in ${input.locality}, Hyderabad.`,
    `Forecast Mean AQI: ${input.window.mean_aqi} (${input.window.category})`,
    `Forecast Mean PM2.5: ${input.window.mean_pm25.toFixed(1)} ug/m3`,
    `Verdict: ${input.window.verdict}`,
    `IST Window: ${input.window.start_ist} - ${input.window.end_ist}`,
    `Scheduled via AirSense Hyderabad Air Quality Almanac.`,
  ].join('\n');
}

function recurrenceRule(recurrence: CalendarRecurrence): string | null {
  if (recurrence === 'daily_5') return 'FREQ=DAILY;COUNT=5';
  if (recurrence === 'weekly_4') return 'FREQ=WEEKLY;COUNT=4';
  return null;
}

export function buildCleanWindowIcs(input: CleanWindowEventInput): string {
  const startDt = new Date(input.window.start_ts);
  const endDt = new Date(startDt.getTime() + 60 * 60 * 1000);
  const dtStamp = formatUtcIcsStamp(new Date().toISOString());
  const dtStart = formatUtcIcsStamp(startDt.toISOString());
  const dtEnd = formatUtcIcsStamp(endDt.toISOString());
  const uid = `airsense-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@airsense.hyd`;
  const rrule = recurrenceRule(input.recurrence);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AirSense Hyderabad//Clean Air Window//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(buildEventSummary(input))}`,
    `LOCATION:${escapeIcsText(`${input.locality}, Hyderabad, Telangana`)}`,
    `DESCRIPTION:${escapeIcsText(buildEventDescription(input))}`,
    ...(rrule ? [`RRULE:${rrule}`] : []),
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Clean air outdoor window starts in 15 minutes',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadCleanWindowIcs(input: CleanWindowEventInput): void {
  const ics = buildCleanWindowIcs(input);
  const blob = new Blob([ics], {type: 'text/calendar;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const slug = input.locality.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const link = document.createElement('a');
  link.href = url;
  link.download = `airsense-${slug}-${input.activity}-window.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildGoogleCalendarUrl(input: CleanWindowEventInput): string {
  const startDt = new Date(input.window.start_ts);
  const endDt = new Date(startDt.getTime() + 60 * 60 * 1000);
  const dates = `${formatUtcIcsStamp(startDt.toISOString())}/${formatUtcIcsStamp(endDt.toISOString())}`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: buildEventSummary(input),
    dates,
    location: `${input.locality}, Hyderabad, Telangana`,
    details: buildEventDescription(input),
    ctz: 'Asia/Kolkata',
  });
  const rrule = recurrenceRule(input.recurrence);
  if (rrule) {
    params.set('recur', `RRULE:${rrule}`);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
