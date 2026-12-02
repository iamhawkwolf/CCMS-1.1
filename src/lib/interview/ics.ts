// T10.5: a calendar file (.ics) that opens in Google Calendar, Outlook and Apple Calendar. Written by hand to RFC 5545:
// CRLF line ends, text escaped, lines folded at 75 bytes, times in UTC. A cancelled interview carries STATUS:CANCELLED and a
// higher SEQUENCE, so a calendar that already has the old one removes or updates it.

export interface IcsEvent {
  /** Stays the same for the life of the interview, so changes update the same calendar entry. */
  uid: string;
  start: Date;
  durationMins: number;
  summary: string;
  description?: string | null;
  location?: string | null;
  url?: string | null;
  cancelled?: boolean;
  /** Bumped on every reschedule or cancellation. */
  sequence?: number;
  organizerName?: string | null;
  now?: Date;
}

const utc = (d: Date): string => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const esc = (s: string): string => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold to 75 bytes per line, continuing with a space, never splitting a multi-byte character. */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length === 0 ? 75 : 74)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Characters that could start a new property inside a value are removed first, so a title cannot add lines to the file. */
const oneLine = (s: string): string => s.replace(/[\r\n]+/g, " ").trim();

export function buildIcs(e: IcsEvent): string {
  const end = new Date(e.start.getTime() + e.durationMins * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Banyanroot//Interviews//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${e.cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${e.uid.replace(/[^\w@.-]/g, "")}@banyanroot`,
    `DTSTAMP:${utc(e.now ?? new Date())}`,
    `DTSTART:${utc(e.start)}`,
    `DTEND:${utc(end)}`,
    `SEQUENCE:${e.sequence ?? 0}`,
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    `SUMMARY:${esc(oneLine((e.cancelled ? "Cancelled: " : "") + e.summary))}`,
    ...(e.description ? [`DESCRIPTION:${esc(e.description.slice(0, 1500))}`] : []),
    ...(e.location ? [`LOCATION:${esc(oneLine(e.location).slice(0, 300))}`] : []),
    ...(e.url ? [`URL:${oneLine(e.url).slice(0, 500)}`] : []),
    ...(e.organizerName ? [`ORGANIZER;CN=${esc(oneLine(e.organizerName)).replace(/[":]/g, "")}:mailto:no-reply@banyanroot.invalid`] : []),
    ...(e.cancelled ? [] : ["BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY", "DESCRIPTION:Interview in 30 minutes", "END:VALARM"]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
