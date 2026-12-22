import { normalizeDigits } from "../language.ts";

export function parseBirthDate(input: string, today: string): string {
  const text = normalizeDigits(input.trim());
  const parts = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  let day: string, month: string, year: string;
  if (parts) {
    [, day, , month, year] = parts;
  } else if (iso) {
    [, year, month, day] = iso;
  } else if (/^\d{8}$/.test(text)) {
    day = text.slice(0, 2);
    month = text.slice(2, 4);
    year = text.slice(4);
  } else {
    return "";
  }
  const result = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  if (result < "1900-01-01" || result > today) return "";
  const date = new Date(result + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(result) ? result : "";
}

export function displayBirthDate(value: string) {
  return value.split("-").reverse().join("/");
}
