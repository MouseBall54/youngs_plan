const koreanDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });

/** Calendar date in Korea, regardless of the server's time zone. */
export function koreanDateString(date: Date = new Date()): string {
  return koreanDate.format(date);
}
