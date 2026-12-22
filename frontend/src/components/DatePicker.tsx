import { displayBirthDate, parseBirthDate } from "./birthDate";
import { useContext, useId, useEffect, useRef, useState } from "react";
import { Language, useText } from "../language";
import { Icon } from "./Icon";

export function localDay(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}

export function useToday() {
  const [today, setToday] = useState(() => localDay());
  useEffect(() => {
    let timer: number;
    const update = () => {
      const now = new Date();
      setToday(localDay(now));
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      window.clearTimeout(timer);
      timer = window.setTimeout(update, tomorrow.getTime() - now.getTime() + 100);
    };
    update();
    window.addEventListener("focus", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  return today;
}

type Props = {
  label: string;
  value: string;
  onChange: (day: string) => void;
  clearable?: boolean;
  editable?: boolean;
};

export default function DatePicker({ label, value, onChange, clearable, editable }: Props) {
  const lang = useContext(Language);
  const t = useText();
  const today = useToday();
  const inputId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [blurred, setBlurred] = useState(false);
  const invalid = blurred && Boolean(draft) && !value;
  const [cursor, setCursor] = useState(value || today);
  const dialog = useRef<HTMLDialogElement>(null);
  const focusDay = useRef(false);
  const date = new Date(cursor + "T12:00:00");
  const year = date.getFullYear();
  const month = date.getMonth();
  const maxYear = Number(today.slice(0, 4));
  const maxMonth = Number(today.slice(5, 7)) - 1;
  const firstWeekday = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const format = (day: string) => new Date(day + "T12:00:00").toLocaleDateString(lang, {
    day: "numeric", month: "short", year: "numeric", calendar: "gregory",
  });
  const choose = (day: string) => {
    setDraft(null);
    setBlurred(false);
    onChange(day);
    dialog.current?.close();
  };
  const browse = (y: number, m: number) => {
    const day = Math.min(date.getDate(), new Date(y, m + 1, 0).getDate());
    const next = localDay(new Date(y, m, day));
    setCursor(next > today ? today : next);
  };
  useEffect(() => {
    if (focusDay.current) {
      dialog.current?.querySelector<HTMLButtonElement>('[data-cursor="true"]')?.focus();
      focusDay.current = false;
    }
  }, [cursor]);

  const openCalendar = () => {
    setCursor(value || today);
    dialog.current?.showModal();
    requestAnimationFrame(() => {
      dialog.current?.querySelector<HTMLButtonElement>('[data-cursor="true"]')?.focus();
    });
  };

  return <>
    {editable ? <div className="birth-date">
      <label htmlFor={inputId}>{label} <bdi>{lang === "ar" ? "يوم / شهر / سنة" : "DD/MM/YYYY"}</bdi></label>
      <div className="date-trigger">
        <input id={inputId} type="text" inputMode="numeric" autoComplete="bday"
          dir="ltr" placeholder="31/12/2000" value={draft ?? displayBirthDate(value)}
          aria-invalid={invalid} aria-describedby={invalid ? inputId + "-error" : undefined}
          onChange={event => {
            const text = event.target.value;
            setDraft(text);
            setBlurred(false);
            onChange(parseBirthDate(text, today));
          }}
          onBlur={() => {
            setBlurred(true);
            if (value) setDraft(null);
          }} />
        <button type="button" aria-haspopup="dialog" aria-label={t("Open calendar")} onClick={openCalendar}>
          <Icon name="calendar" size={19} />
        </button>
      </div>
      {invalid && <small role="alert" id={inputId + "-error"}>
        {t("Enter a valid date from 1900 through today.")}
      </small>}
    </div> : <button type="button" className="date-trigger" aria-haspopup="dialog"
      aria-label={value ? label + ", " + format(value) : label} onClick={openCalendar}>
      <Icon name="calendar" size={17} />
      <span>{value ? format(value) : label}</span>
      <Icon name="chevron" size={14} />
    </button>}
    <dialog className="date-dialog" ref={dialog} aria-label={label}
      onMouseDown={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
      <div className="date-body">
        <div className="date-title">
          <strong>{label}</strong>
          <button type="button" aria-label={t("Close calendar")} onClick={() => dialog.current?.close()}><Icon name="close" size={17} /></button>
        </div>
        <div className="date-month">
          <button type="button" aria-label={t("Previous month")} disabled={year === 1900 && month === 0}
            onClick={() => browse(year, month - 1)}><Icon name="chevron" size={16} /></button>
          <select value={month} aria-label={t("Month")} onChange={e => browse(year, Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i} disabled={year === maxYear && i > maxMonth}>
              {new Date(year, i, 1).toLocaleDateString(lang, { month: "long", calendar: "gregory" })}
            </option>)}
          </select>
          <select value={year} aria-label={t("Year")} onChange={e => browse(Number(e.target.value), month)}>
            {Array.from({ length: maxYear - 1899 }, (_, i) => <option key={i} value={maxYear - i}>{maxYear - i}</option>)}
          </select>
          <button type="button" aria-label={t("Next month")} disabled={year === maxYear && month === maxMonth}
            onClick={() => browse(year, month + 1)}><Icon name="chevron" size={16} /></button>
        </div>
        <div className="date-days">
          {Array.from({ length: 7 }, (_, i) => <small key={i}>
            {new Date(2023, 0, 1 + i).toLocaleDateString(lang, { weekday: lang === "ar" ? "narrow" : "short" })}
          </small>)}
          {Array.from({ length: days }, (_, i) => {
            const day = localDay(new Date(year, month, i + 1));
            return <button type="button" key={day} style={i === 0 ? { gridColumnStart: firstWeekday + 1 } : undefined}
              aria-label={format(day)} aria-current={day === today ? "date" : undefined}
              aria-pressed={day === value} disabled={day > today} data-cursor={day === cursor}
              tabIndex={day === cursor ? 0 : -1}
              onKeyDown={event => {
                const step = lang === "ar" ? -1 : 1;
                const offsets: Record<string, number> = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -step, ArrowRight: step };
                const offset = offsets[event.key];
                if (!offset) return;
                event.preventDefault();
                const next = localDay(new Date(year, month, i + 1 + offset));
                if (next < "1900-01-01" || next > today) return;
                focusDay.current = true;
                setCursor(next);
              }}
              onClick={() => choose(day)}>{(i + 1).toLocaleString(lang)}</button>;
          })}
        </div>
        <div className="date-footer">
          {clearable && <button type="button" onClick={() => choose("")}>{t("Clear")}</button>}
          <button type="button" onClick={() => choose(today)}>{t("Today")}</button>
        </div>
      </div>
    </dialog>
  </>;
}
