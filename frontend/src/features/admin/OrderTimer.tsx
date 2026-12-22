import { useContext, useEffect, useState } from "react";
import type { Order } from "../../dtos/admin";
import { Language, normalizeDigits, useText } from "../../language";
import "./orderTimer.css";

export default function OrderTimer({ order, saving, onChange }: {
  order: Order;
  saving: boolean;
  onChange: (minutes?: number) => void;
}) {
  const lang = useContext(Language);
  const t = useText();
  const [input, setInput] = useState(String(order.minutes ?? 15));
  useEffect(() => setInput(String(order.minutes ?? 15)), [order.minutes, order.readyAt]);
  const ready = order.status === "Ready";
  if (!["Sent", "Confirmed", "Preparing"].includes(order.status) && !(ready && order.readyAt)) return null;
  const minutes = Number(input);
  const valid = /^\d+$/.test(input) && minutes >= 1 && minutes <= 240;
  const deadline = order.readyAt && new Date(Date.parse(order.readyAt) + (ready ? 300000 : 0));
  return <section className="order-timer">
    <strong>{t("Automatic progress")}</strong>
    {deadline && <div aria-live="polite">
      {t(ready ? "Completes at" : "Ready at")} <bdi>{deadline.toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit" })}</bdi>
    </div>}
    {!ready && <>
      <label htmlFor="timer-minutes">{t("Minutes until ready (1–240)")}</label>
      <div className="timer-controls">
        <input id="timer-minutes" type="text" inputMode="numeric" value={input} dir="ltr"
          aria-invalid={!valid} disabled={saving} onChange={e => setInput(normalizeDigits(e.target.value))} />
        <button type="button" disabled={!valid || saving} onClick={() => onChange(minutes)}>
          {t(order.readyAt ? "Restart timer" : order.status === "Sent" ? "Accept & start timer" : "Start timer")}
        </button>
      </div>
      <small>{t("Preparation starts automatically. Orders complete 5 minutes after the ready time.")}</small>
    </>}
    {order.readyAt && <button className="stop-timer" disabled={saving} onClick={() => onChange()}>
      {t("Switch to manual")}
    </button>}
  </section>;
}
