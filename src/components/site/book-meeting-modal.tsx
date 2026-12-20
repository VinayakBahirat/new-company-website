import { useEffect, useState, type FormEvent } from "react";
import {
  Calendar,
  Clock,
  CheckCircle2,
  Loader2,
  Download,
  ExternalLink,
  Mail,
  Info,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SERVICES } from "@/content/site";
import {
  MEETING_RECIPIENTS,
  INDIAN_TIMEZONE,
  INDIAN_TIMEZONE_LABEL,
  bookMeeting,
  downloadIcsFile,
  fetchBookedSlotsForDate,
  getCurrentIstDateString,
  getCurrentIstTimeString,
  hasOverlappingSlot,
  isPastMeetingTime,
  type BusySlot,
  type MeetingBookingResult,
} from "@/lib/meeting";
import { cn } from "@/lib/utils";

type BookMeetingModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const TIME_SLOTS = [
  { label: "10:00 AM", value: "10:00" },
  { label: "11:00 AM", value: "11:00" },
  { label: "12:00 PM", value: "12:00" },
  { label: "02:00 PM", value: "14:00" },
  { label: "03:30 PM", value: "15:30" },
  { label: "05:00 PM", value: "17:00" },
  { label: "06:30 PM", value: "18:30" },
  { label: "08:00 PM", value: "20:00" },
];

const DURATIONS = [15, 30, 45, 60];

function getFirstAvailableTime(dateStr: string, durationMinutes: number, busy: BusySlot[]): string {
  const available = TIME_SLOTS.find(
    (s) =>
      !isPastMeetingTime(dateStr, s.value) &&
      !hasOverlappingSlot(dateStr, s.value, durationMinutes, busy),
  );
  return available ? available.value : TIME_SLOTS[0]?.value ?? "11:00";
}

export function BookMeetingModal({ open, onOpenChange }: BookMeetingModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<MeetingBookingResult | null>(null);
  const [busySlots, setBusySlots] = useState<BusySlot[]>([]);
  const [slotError, setSlotError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [referencePerson, setReferencePerson] = useState("");
  const [topic, setTopic] = useState("Discovery Call");
  const [date, setDate] = useState(getCurrentIstDateString);
  const [time, setTime] = useState("11:00");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [notes, setNotes] = useState("");
  const timezone = INDIAN_TIMEZONE;

  useEffect(() => {
    if (!open || !date) return;
    let active = true;
    fetchBookedSlotsForDate(date).then((slots) => {
      if (!active) return;
      setBusySlots(slots);
      setTime((prevTime) => {
        if (
          isPastMeetingTime(date, prevTime) ||
          hasOverlappingSlot(date, prevTime, durationMinutes, slots)
        ) {
          return getFirstAvailableTime(date, durationMinutes, slots);
        }
        return prevTime;
      });
    });
    return () => {
      active = false;
    };
  }, [open, date, durationMinutes]);

  useEffect(() => {
    if (!date || !time) {
      setSlotError(null);
      return;
    }
    if (isPastMeetingTime(date, time)) {
      setSlotError("This time has already passed (IST). Please select a future time.");
    } else if (hasOverlappingSlot(date, time, durationMinutes, busySlots)) {
      setSlotError("A meeting is already scheduled at this time. Please choose another slot.");
    } else {
      setSlotError(null);
    }
  }, [date, time, durationMinutes, busySlots]);

  function resetForm() {
    const today = getCurrentIstDateString();
    setResult(null);
    setSlotError(null);
    setName("");
    setEmail("");
    setPhone("");
    setCompany("");
    setReferencePerson("");
    setTopic("Discovery Call");
    setDate(today);
    setTime(getFirstAvailableTime(today, 30, busySlots));
    setDurationMinutes(30);
    setNotes("");
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && result) {
      resetForm();
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;
    if (!name.trim() || !email.trim() || !date || !time) {
      toast.error("Please fill in your name, email, date, and time.");
      return;
    }
    if (isPastMeetingTime(date, time)) {
      const msg = "Selected time has already passed (IST). Please choose a future time.";
      setSlotError(msg);
      toast.error(msg);
      return;
    }
    if (hasOverlappingSlot(date, time, durationMinutes, busySlots)) {
      const msg = "A meeting is already scheduled at this time. Please choose another slot.";
      setSlotError(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const bookingResult = await bookMeeting({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        company: company.trim() || undefined,
        referencePerson: referencePerson.trim() || undefined,
        topic,
        date,
        time,
        durationMinutes,
        timezone,
        notes: notes.trim() || undefined,
      });

      setResult(bookingResult);
      const updatedSlots = await fetchBookedSlotsForDate(date);
      setBusySlots(updatedSlots);

      if (bookingResult.calendarSyncedAutomatically) {
        toast.success("Meeting scheduled & added to Google Calendar!");
      } else {
        toast.success("Meeting request sent! Click 'Add to Google Calendar' to save the event.");
      }
    } catch (error) {
      console.error("Meeting booking failed:", error);
      const message =
        error instanceof Error ? error.message : "Could not schedule meeting. Please try again.";
      setSlotError(message);
      toast.error(message);
      const updatedSlots = await fetchBookedSlotsForDate(date);
      setBusySlots(updatedSlots);
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass =
    "h-10 w-full rounded-xl border border-border bg-background/60 px-3.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/50 focus:ring-2 focus:ring-primary/20";
  const labelClass =
    "text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-lenis-prevent=""
        className="max-h-[90vh] overflow-y-auto overscroll-contain border-border/80 bg-background/95 p-6 backdrop-blur-xl sm:max-w-[560px] sm:rounded-2xl"
      >
        <DialogHeader>
          <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Calendar className="h-3.5 w-3.5" />
            Free Consultation
          </div>
          <DialogTitle className="text-xl font-semibold tracking-tight">
            {result ? "Meeting Scheduled" : "Book a Meeting"}
          </DialogTitle>
          <DialogDescription>
            {result
              ? "Your meeting details have been prepared and sent to our team."
              : "Pick a date and time that works for you. We'll add it to Google Calendar and send invites."}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="mt-2 space-y-5">
            <div className="flex flex-col items-center rounded-2xl border border-primary/20 bg-primary/5 p-5 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/15 text-primary">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <p className="text-base font-semibold text-foreground">
                {topic} with {name}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {date} at {time} ({durationMinutes} min · {INDIAN_TIMEZONE_LABEL})
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground">
                <Mail className="h-3.5 w-3.5 text-primary" />
                <span>Sent to: {MEETING_RECIPIENTS.join(", ")}</span>
              </div>
              {result.calendarSyncedAutomatically ? (
                <span className="mt-3 inline-flex items-center rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-500">
                  Added to Google Calendar automatically
                </span>
              ) : null}
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <a
                href={result.googleCalendarUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Calendar className="h-4 w-4" />
                Add to Google Calendar
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => downloadIcsFile(result.icsContent)}
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-glass px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:border-primary/40"
              >
                <Download className="h-4 w-4" />
                Download .ics Invite
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-border/60 pt-3">
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Book another time
              </button>
              <button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-2 grid gap-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-name" className={labelClass}>
                  Your Name *
                </label>
                <input
                  id="meeting-name"
                  type="text"
                  required
                  placeholder="Ravi Mehta"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-email" className={labelClass}>
                  Email Address *
                </label>
                <input
                  id="meeting-email"
                  type="email"
                  required
                  placeholder="ravi@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-phone" className={labelClass}>
                  Phone / WhatsApp
                </label>
                <input
                  id="meeting-phone"
                  type="tel"
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-company" className={labelClass}>
                  Company
                </label>
                <input
                  id="meeting-company"
                  type="text"
                  placeholder="Acme Corp"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-reference" className={labelClass}>
                  Reference Person Name
                </label>
                <input
                  id="meeting-reference"
                  type="text"
                  placeholder="Who referred you? (optional)"
                  value={referencePerson}
                  onChange={(e) => setReferencePerson(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-topic" className={labelClass}>
                  Meeting Topic
                </label>
                <select
                  id="meeting-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className={inputClass}
                >
                  <option value="Discovery Call">Discovery Call</option>
                  {SERVICES.map((s) => (
                    <option key={s.slug} value={s.title}>
                      {s.title}
                    </option>
                  ))}
                  <option value="Technical Consultation">Technical Consultation</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-date" className={labelClass}>
                  Select Date *
                </label>
                <input
                  id="meeting-date"
                  type="date"
                  required
                  min={getCurrentIstDateString()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="meeting-time" className={labelClass}>
                  Time ({INDIAN_TIMEZONE_LABEL}) *
                </label>
                <div className="relative">
                  <input
                    id="meeting-time"
                    type="time"
                    required
                    min={date === getCurrentIstDateString() ? getCurrentIstTimeString() : undefined}
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {slotError ? (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{slotError}</span>
              </div>
            ) : null}

            <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                <strong className="font-medium text-foreground">Note:</strong> All meetings are scheduled by default in{" "}
                <strong className="font-medium text-foreground">Indian Standard Time (IST · UTC+05:30)</strong>.
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className={labelClass}>Quick Time Slots</span>
              <div className="grid grid-cols-4 gap-1.5">
                {TIME_SLOTS.map((slot) => {
                  const isPast = isPastMeetingTime(date, slot.value);
                  const isBooked = hasOverlappingSlot(date, slot.value, durationMinutes, busySlots);
                  const isUnavailable = isPast || isBooked;

                  return (
                    <button
                      key={slot.value}
                      type="button"
                      disabled={isUnavailable}
                      title={
                        isPast
                          ? "Time already passed"
                          : isBooked
                            ? "Already booked"
                            : undefined
                      }
                      onClick={() => setTime(slot.value)}
                      className={cn(
                        "rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors",
                        isUnavailable
                          ? "cursor-not-allowed border-border/40 bg-muted/30 text-muted-foreground/40 line-through"
                          : time === slot.value
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border bg-glass text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      )}
                    >
                      {slot.label}
                      {isBooked && !isPast ? (
                        <span className="block text-[9px] no-underline font-normal">Booked</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className={labelClass}>Duration</span>
              <div className="flex flex-wrap gap-2">
                {DURATIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDurationMinutes(mins)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                      durationMinutes === mins
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-glass text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    )}
                  >
                    <Clock className="h-3 w-3" />
                    {mins} min
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="meeting-notes" className={labelClass}>
                Agenda / Notes (Optional)
              </label>
              <textarea
                id="meeting-notes"
                rows={2}
                placeholder="Share anything you'd like us to prepare before the call..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/50 focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || Boolean(slotError)}
              className="focus-ring mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-all hover:shadow-[0_0_30px_-6px_var(--ring)] disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scheduling Meeting...
                </>
              ) : (
                <>
                  <Calendar className="h-4 w-4" />
                  Confirm & Schedule Meeting
                </>
              )}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
