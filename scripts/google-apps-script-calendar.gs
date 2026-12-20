/**
 * Free Google Calendar + Email Invite Automation (Google Apps Script)
 *
 * Features:
 * - Prevents booking in the past
 * - Prevents double-booking at the same time (using LockService + CalendarApp.getEvents)
 * - Exposes doGet(?date=YYYY-MM-DD) so the website can disable already-booked slots
 *
 * Setup (2 minutes, 100% free):
 * 1. Go to https://script.google.com and sign in with sumanixsolutions@gmail.com
 * 2. Click "New project" and paste this entire file.
 * 3. Click "Deploy" -> "New deployment" -> Type: "Web app"
 *    - Execute as: "Me (sumanixsolutions@gmail.com)"
 *    - Who has access: "Anyone"
 * 4. Authorize Google Calendar & Gmail permissions when prompted.
 * 5. Copy the Web App URL and add it to your .env (and Netlify env vars) as:
 *    VITE_MEETING_WEBHOOK_URL=https://script.google.com/macros/s/YOUR_ID/exec
 */

const RECIPIENTS = [
  "vedangsumanix@gmail.com",
  "sumanixsolutions@gmail.com",
];

function doGet(e) {
  try {
    const dateParam = e && e.parameter && e.parameter.date;
    if (!dateParam) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true, busy: [] })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const dayStart = new Date(dateParam + "T00:00:00+05:30");
    const dayEnd = new Date(dateParam + "T23:59:59+05:30");
    const events = CalendarApp.getDefaultCalendar().getEvents(dayStart, dayEnd);

    const busy = events
      .filter(function (ev) {
        return !ev.isAllDayEvent();
      })
      .map(function (ev) {
        return {
          startIso: ev.getStartTime().toISOString(),
          endIso: ev.getEndTime().toISOString(),
        };
      });

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, busy: busy })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, busy: [], error: err.toString() })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    const data = JSON.parse(e.postData.contents);
    const startTime = new Date(data.startIso);
    const endTime = new Date(data.endIso);

    if (isNaN(startTime.getTime()) || isNaN(endTime.getTime()) || endTime <= startTime) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, code: "INVALID_TIME", error: "Invalid meeting time." })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (startTime.getTime() <= Date.now()) {
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: false,
          code: "PAST_TIME",
          error: "Selected time has already passed. Please choose a future time slot.",
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const conflicts = CalendarApp.getDefaultCalendar()
      .getEvents(startTime, endTime)
      .filter(function (ev) {
        return !ev.isAllDayEvent();
      });

    if (conflicts.length > 0) {
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: false,
          code: "SLOT_TAKEN",
          error: "This time slot is already booked. Please choose another time.",
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const title =
      "Sumanix Solutions × " +
      data.name +
      (data.company ? " (" + data.company + ")" : "") +
      " — " +
      data.topic;

    const description = [
      "Meeting booked via Sumanix Solutions website",
      "",
      "Client: " + data.name,
      "Email: " + data.email,
      data.phone ? "Phone / WhatsApp: " + data.phone : "",
      data.company ? "Company: " + data.company : "",
      data.referencePerson ? "Reference Person: " + data.referencePerson : "",
      "Topic: " + data.topic,
      "Timezone: " + data.timezone,
      data.notes ? "\nNotes:\n" + data.notes : "",
    ]
      .filter(Boolean)
      .join("\n");

    const guests = Array.from(
      new Set([...RECIPIENTS, ...(data.recipients || []), data.email].filter(Boolean))
    ).join(",");

    const event = CalendarApp.getDefaultCalendar().createEvent(title, startTime, endTime, {
      description: description,
      guests: guests,
      sendInvites: true,
      location: "Google Meet / Online",
    });

    const subject = "New Meeting Booked: " + data.name + " (" + data.topic + ")";
    const body =
      "A new meeting has been added to Google Calendar.\n\n" +
      description +
      "\n\nStart: " +
      startTime.toString() +
      "\nEnd: " +
      endTime.toString() +
      "\nEvent ID: " +
      event.getId();

    MailApp.sendEmail({
      to: RECIPIENTS.join(","),
      replyTo: data.email,
      subject: subject,
      body: body,
    });

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, eventId: event.getId() })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: err.toString() })
    ).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
