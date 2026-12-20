import { sendContactEmail } from "./emailjs";

export const MEETING_RECIPIENTS = [
  "vedangsumanix@gmail.com",
  "sumanixsolutions@gmail.com",
] as const;

export const INDIAN_TIMEZONE = "Asia/Kolkata";
export const INDIAN_TIMEZONE_LABEL = "IST (UTC+05:30)";

export interface MeetingBookingData {
  name: string;
  email: string;
  phone?: string | undefined;
  company?: string | undefined;
  referencePerson?: string | undefined;
  topic: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm (24h)
  durationMinutes: number;
  timezone: string;
  notes?: string | undefined;
}

export interface MeetingBookingResult {
  calendarSyncedAutomatically: boolean;
  emailSent: boolean;
  meetLink?: string | undefined;
  googleCalendarUrl: string;
  icsContent: string;
}

export interface BusySlot {
  start: number;
  end: number;
}

const LOCAL_BOOKINGS_KEY = "sumanix_booked_meetings_v1";

function getEnvVar(key: string): string | undefined {
  if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env[key]) {
    return import.meta.env[key] as string;
  }
  if (typeof process !== "undefined" && process.env && process.env[key]) {
    return process.env[key] as string;
  }
  return undefined;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Formats a local date (YYYY-MM-DD) and time (HH:mm) into UTC YYYYMMDDTHHmmssZ
 * for Google Calendar links and .ics files.
 */
function toUtcCompactString(date: Date): string {
  return (
    date.getUTCFullYear() +
    pad2(date.getUTCMonth() + 1) +
    pad2(date.getUTCDate()) +
    "T" +
    pad2(date.getUTCHours()) +
    pad2(date.getUTCMinutes()) +
    pad2(date.getUTCSeconds()) +
    "Z"
  );
}

/**
 * Formats a Date into IST YYYYMMDDTHHmmss (no Z) for Google Calendar `dates` + `ctz=Asia/Kolkata`.
 */
function toIstCompactString(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: INDIAN_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";

  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}${get("month")}${get("day")}T${hour}${get("minute")}${get("second")}`;
}

export function computeMeetingWindow(dateStr: string, timeStr: string, durationMinutes: number) {
  // Always interpret selected date & time in Indian Standard Time (IST, UTC+05:30)
  const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const start = new Date(`${dateStr}T${normalizedTime}+05:30`);
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;
  const end = new Date(safeStart.getTime() + durationMinutes * 60 * 1000);
  return { start: safeStart, end };
}

export function getCurrentIstDateString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: INDIAN_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function getCurrentIstTimeString(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: INDIAN_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

export function isPastMeetingTime(dateStr: string, timeStr: string): boolean {
  if (!dateStr || !timeStr) return false;
  const { start } = computeMeetingWindow(dateStr, timeStr, 1);
  return start.getTime() <= Date.now();
}

export function hasOverlappingSlot(
  dateStr: string,
  timeStr: string,
  durationMinutes: number,
  busySlots: BusySlot[],
): boolean {
  if (!dateStr || !timeStr || busySlots.length === 0) return false;
  const { start, end } = computeMeetingWindow(dateStr, timeStr, durationMinutes);
  const s = start.getTime();
  const e = end.getTime();
  return busySlots.some((slot) => s < slot.end && e > slot.start);
}

function getLocalBookedSlots(dateStr: string): BusySlot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<{ date: string; start: number; end: number }>;
    const now = Date.now();
    // Keep only future/today entries
    const active = parsed.filter((item) => item.end > now - 24 * 60 * 60 * 1000);
    if (active.length !== parsed.length) {
      window.localStorage.setItem(LOCAL_BOOKINGS_KEY, JSON.stringify(active));
    }
    return active
      .filter((item) => item.date === dateStr)
      .map((item) => ({ start: item.start, end: item.end }));
  } catch {
    return [];
  }
}

function saveLocalBookedSlot(dateStr: string, start: number, end: number): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(LOCAL_BOOKINGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Array<{ date: string; start: number; end: number }>) : [];
    parsed.push({ date: dateStr, start, end });
    window.localStorage.setItem(LOCAL_BOOKINGS_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors
  }
}

export async function fetchBookedSlotsForDate(dateStr: string): Promise<BusySlot[]> {
  const localSlots = getLocalBookedSlots(dateStr);
  const webhookUrl =
    getEnvVar("VITE_MEETING_WEBHOOK_URL") || getEnvVar("MEETING_WEBHOOK_URL");

  if (!webhookUrl) {
    return localSlots;
  }

  try {
    const url = new URL(webhookUrl);
    url.searchParams.set("date", dateStr);
    const response = await fetch(url.toString(), { method: "GET" });
    if (!response.ok) return localSlots;

    const payload = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      busy?: Array<{ startIso: string; endIso: string }>;
    };

    if (!payload.ok || !Array.isArray(payload.busy)) return localSlots;

    const remoteSlots: BusySlot[] = payload.busy
      .map((item) => ({
        start: new Date(item.startIso).getTime(),
        end: new Date(item.endIso).getTime(),
      }))
      .filter((item) => !Number.isNaN(item.start) && !Number.isNaN(item.end));

    return [...localSlots, ...remoteSlots];
  } catch {
    return localSlots;
  }
}

export function buildGoogleCalendarUrl(data: MeetingBookingData): string {
  const { start, end } = computeMeetingWindow(data.date, data.time, data.durationMinutes);
  const title = `Sumanix Solutions × ${data.name}${data.company ? ` (${data.company})` : ""} — ${data.topic}`;
  const details = [
    `Meeting booked via Sumanix Solutions website`,
    ``,
    `Client: ${data.name}`,
    `Email: ${data.email}`,
    data.phone ? `Phone / WhatsApp: ${data.phone}` : null,
    data.company ? `Company: ${data.company}` : null,
    data.referencePerson ? `Reference Person: ${data.referencePerson}` : null,
    `Topic: ${data.topic}`,
    `Timezone: ${data.timezone}`,
    data.notes ? `\nNotes:\n${data.notes}` : null,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${toIstCompactString(start)}/${toIstCompactString(end)}`,
    ctz: INDIAN_TIMEZONE,
    details,
    location: "Google Meet / Online",
  });

  for (const recipient of MEETING_RECIPIENTS) {
    params.append("add", recipient);
  }
  if (data.email) {
    params.append("add", data.email);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsInvite(data: MeetingBookingData): string {
  const { start, end } = computeMeetingWindow(data.date, data.time, data.durationMinutes);
  const nowStamp = toUtcCompactString(new Date());
  const uid = `meeting-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@sumanixsolutions.com`;
  const summary = `Sumanix Solutions × ${data.name} — ${data.topic}`;
  const description = [
    `Client: ${data.name}`,
    `Email: ${data.email}`,
    data.phone ? `Phone: ${data.phone}` : "",
    data.company ? `Company: ${data.company}` : "",
    data.referencePerson ? `Reference Person: ${data.referencePerson}` : "",
    `Topic: ${data.topic}`,
    data.notes ? `Notes: ${data.notes}` : "",
  ]
    .filter(Boolean)
    .join("\\n");

  const attendeeLines = [
    ...MEETING_RECIPIENTS.map(
      (email) => `ATTENDEE;CN=${email};RSVP=TRUE:mailto:${email}`
    ),
    `ATTENDEE;CN=${data.name};RSVP=TRUE:mailto:${data.email}`,
  ];

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Sumanix Solutions//Meeting Scheduler//EN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${toUtcCompactString(start)}`,
    `DTEND:${toUtcCompactString(end)}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    "LOCATION:Google Meet / Online",
    `ORGANIZER;CN=Sumanix Solutions:mailto:${MEETING_RECIPIENTS[1]}`,
    ...attendeeLines,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export function downloadIcsFile(icsContent: string, filename = "sumanix-meeting.ics"): void {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Books a meeting:
 * 1. If VITE_MEETING_WEBHOOK_URL (free Google Apps Script Web App) is configured,
 *    posts the booking to create a Google Calendar event + Google Meet link and
 *    automatically send official Google Calendar invites to vedangsumanix@gmail.com,
 *    sumanixsolutions@gmail.com, and the client.
 * 2. Sends an EmailJS notification with all meeting details and calendar link.
 */
export async function bookMeeting(data: MeetingBookingData): Promise<MeetingBookingResult> {
  if (isPastMeetingTime(data.date, data.time)) {
    throw new Error("Selected time has already passed. Please choose a future time slot.");
  }

  const busySlots = await fetchBookedSlotsForDate(data.date);
  if (hasOverlappingSlot(data.date, data.time, data.durationMinutes, busySlots)) {
    throw new Error("This time slot is already booked. Please choose another time.");
  }

  const googleCalendarUrl = buildGoogleCalendarUrl(data);
  const icsContent = buildIcsInvite(data);
  const { start, end } = computeMeetingWindow(data.date, data.time, data.durationMinutes);

  let calendarSyncedAutomatically = false;
  let meetLink: string | undefined;
  let emailSent = false;

  const webhookUrl =
    getEnvVar("VITE_MEETING_WEBHOOK_URL") || getEnvVar("MEETING_WEBHOOK_URL");

  if (webhookUrl) {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        name: data.name,
        email: data.email,
        phone: data.phone || "",
        company: data.company || "",
        referencePerson: data.referencePerson || "",
        topic: data.topic,
        startIso: start.toISOString(),
        endIso: end.toISOString(),
        durationMinutes: data.durationMinutes,
        timezone: data.timezone,
        notes: data.notes || "",
        recipients: MEETING_RECIPIENTS,
      }),
    });

    if (response.ok) {
      const result = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
        meetLink?: string;
      };
      if (result.ok === false) {
        if (result.code === "SLOT_TAKEN") {
          saveLocalBookedSlot(data.date, start.getTime(), end.getTime());
        }
        throw new Error(result.error || "Unable to schedule meeting for this slot.");
      }
      calendarSyncedAutomatically = true;
      meetLink = result.meetLink;
    }
  }

  // Always attempt EmailJS notification so team gets instant email confirmation
  try {
    const formattedDateTime = start.toLocaleString("en-IN", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: INDIAN_TIMEZONE,
    });

    await sendContactEmail({
      name: data.name,
      email: data.email,
      phone: data.phone,
      company: data.company,
      scope: `Meeting Request: ${data.topic}`,
      budget: `${data.durationMinutes} mins (${data.timezone})`,
      message: [
        `New Meeting Scheduled!`,
        `Date & Time: ${formattedDateTime} (${data.timezone})`,
        `Duration: ${data.durationMinutes} minutes`,
        `Topic: ${data.topic}`,
        data.referencePerson ? `Reference Person: ${data.referencePerson}` : null,
        `Send Invites To: ${MEETING_RECIPIENTS.join(", ")}`,
        meetLink ? `Google Meet: ${meetLink}` : null,
        data.notes ? `Client Notes: ${data.notes}` : null,
        ``,
        `One-Click Add to Google Calendar:`,
        googleCalendarUrl,
      ]
        .filter((l) => l !== null)
        .join("\n"),
    });
    emailSent = true;
  } catch (err) {
    console.warn("EmailJS notification failed:", err);
  }

  // Record this booked slot locally so the same time cannot be double-booked
  saveLocalBookedSlot(data.date, start.getTime(), end.getTime());

  return {
    calendarSyncedAutomatically,
    emailSent,
    meetLink,
    googleCalendarUrl,
    icsContent,
  };
}
