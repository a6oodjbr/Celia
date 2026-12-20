import { Language } from "./language";
import { checkModelReady, unlock, openTable, tableToken } from "./services/api";
import { Logo, LogoMark, UtilityButtons } from "./components/Brand";
import { useEffect, useState } from "react";
import type { MenuItem } from "./types/menu";
import { applyMenuEvent, getMenu, getOrderWebSocketUrl } from "./services/api";
import { CustomerApp } from "./features/customer/CustomerApp";
import { AdminApp } from "./features/admin/AdminApp";
import type { Lang } from "./components/Brand";

export default function App() {
  const isAdmin = import.meta.env.MODE === "admin" ||
    (import.meta.env.MODE !== "customer" && window.location.pathname.startsWith("/admin"));
  const [startup, setStartup] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    if (startup !== "loading") return;
    const controller = new AbortController();
    let timer = 0;
    const timeout = window.setTimeout(() => {
      controller.abort();
      setStartup("failed");
    }, 60000);
    const check = async () => {
      const ready = await checkModelReady(controller.signal).catch(() => false);
      if (controller.signal.aborted) return;
      if (ready) setStartup("ready");
      else timer = window.setTimeout(check, 1500);
    };
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(timer);
    };
  }, [startup]);
  const [table, setTable] = useState<number | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  useEffect(() => {
    if (startup !== "ready" || isAdmin || !tableToken) return;
    let active = true;
    void openTable().then(row => { if (active) setTable(row.table_number); })
      .catch(() => { if (active) setQrFailed(true); });
    return () => { active = false; };
  }, [isAdmin, startup]);
  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener("hashchange", reload);
    return () => window.removeEventListener("hashchange", reload);
  }, []);

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState(false);
  const [menuRetry, setMenuRetry] = useState(0);
  const [dark, setDark] = useState(() => localStorage.getItem("celia-theme") === "dark");
  const [lang, setLang] = useState<Lang>(
    () => (localStorage.getItem("celia-lang") as Lang) || "en",
  );
  useEffect(() => {
    let active = true;
    if (startup !== "ready" || (!isAdmin && !table)) return;
    setMenuLoading(true);
    setMenuError(false);
    void getMenu()
      .then((items) => { if (active) setMenuItems(items); })
      .catch((error) => {
        console.error("Unable to load the menu from the backend.", error);
        if (active) setMenuError(true);
      })
      .finally(() => {
        if (active) {
          setMenuLoading(false);
        }
      });
    return () => { active = false; };
  }, [menuRetry, table, isAdmin, startup]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("celia-theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
    localStorage.setItem("celia-lang", lang);
  }, [lang]);
  useEffect(() => {
    if (startup !== "ready" || menuLoading || menuError) return;
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let disposed = false;
    let attempts = 0;
    let connectedBefore = false;
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl("/api/menu/ws"));
      socket.onopen = () => {
        const wasReconnect = connectedBefore;
        connectedBefore = true;
        attempts = 0;
        if (wasReconnect) void getMenu().then(setMenuItems).catch(console.error);
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { type?: string } & Parameters<typeof applyMenuEvent>[1];
          if (message.type === "menu.updated") {
            setMenuItems((items) => applyMenuEvent(items, message));
          }
        } catch (error) {
          console.error("Invalid menu realtime event", error);
        }
      };
      socket.onclose = () => {
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts++, 30000));
        }
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [startup, menuError, menuLoading]);

  const [locked, setLocked] = useState(true);
  const [error, setError] = useState("");
  const ar = lang === "ar";
  if (startup === "loading") return <SplashScreen ar={ar} />;
  if (startup === "failed") return <SplashScreen ar={ar} onRetry={() => setStartup("loading")} />;
  if (!isAdmin && !table) return <Language.Provider value={lang}>
    <main className="pin-screen">
      <section className="login-modal">
        <UtilityButtons {...{lang,setLang,dark,setDark}} />
        {qrFailed ? <LogoMark className="retry-mark" alt="Celia" /> : <Logo />}
        <h2>{ar ? "امسح رمز الطاولة" : "Scan your table’s QR code"}</h2>
        <p role="status">{qrFailed
          ? ar ? "تعذّر التحقق من الرمز. أعد المحاولة أو اطلب المساعدة من طاقم المطعم." : "We couldn’t verify this code. Try again or ask the staff for help."
          : tableToken ? ar ? "جارٍ التحقق من الرمز…" : "Checking your code…"
          : ar ? "استخدم كاميرا هاتفك لمسح رمز الاستجابة السريعة الموجود على طاولتك." : "Use your phone camera to scan the code provided by the restaurant."}</p>
        {qrFailed && <button className="primary-btn retry-btn" onClick={() => location.reload()}>{ar ? "أعد المحاولة" : "Try again"}</button>}
      </section>
    </main>
  </Language.Provider>;
  if (isAdmin && locked) return <Language.Provider value={lang}><main className="pin-screen">
    <form className="login-modal" onSubmit={async event => {
      event.preventDefault();
      const pin = String(new FormData(event.currentTarget).get("pin"));
      try { await unlock(pin); setLocked(false); }
      catch (err) {
        const detail = err instanceof Error ? err.message : "";
        setError(detail.includes("ADMIN_PIN") ? (ar ? "لم يُضبط رمز الإدارة على الخادم" : detail)
          : detail.includes("minute") ? (ar ? "حاول مجدداً بعد دقيقة" : detail)
          : detail.includes("Incorrect") ? (ar ? "رمز الدخول غير صحيح" : detail)
          : ar ? "تعذّر الاتصال بالخادم" : "Unable to reach the server");
      }
    }}>
      <UtilityButtons {...{lang,setLang,dark,setDark}} />
      <Logo />
      <h2>{ar ? "دخول الإدارة" : "Admin access"}</h2>
      <input className="auth-input" type="password" name="pin" inputMode="numeric" required autoFocus placeholder={ar ? "رمز الدخول" : "Admin PIN"} />
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary-btn">{ar ? "دخول" : "Unlock"}</button>
    </form>
  </main></Language.Provider>;
  if (menuError) return <SplashScreen ar={ar} onRetry={() => setMenuRetry((attempt) => attempt + 1)} />;
  if (menuLoading) return <LoadingCards />;
  return <Language.Provider value={lang}>{isAdmin ? (
    <AdminApp {...{ lang, setLang, dark, setDark, menuItems }} />
  ) : (
    <CustomerApp table={table!} {...{ lang, setLang, dark, setDark, menuItems }} />
  )}</Language.Provider>;
}

function LoadingCards() {
  return (
    <main className="loading-screen" aria-live="polite">
      <div className="loading-screen-head"><span className="skeleton skeleton-title" /><span className="skeleton skeleton-pill" /></div>
      <div className="loading-card-grid">{Array.from({ length: 6 }, (_, index) => <article className="loading-card" key={index}><span className="skeleton skeleton-image" /><span className="skeleton skeleton-line wide" /><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line short" /></article>)}</div>
    </main>
  );
}

function SplashScreen({ ar, onRetry }: { ar: boolean; onRetry?: () => void }) {
  return (
    <main className={onRetry ? "splash-screen splash-error" : "splash-screen"} aria-live="polite">
      <LogoMark className="splash-mark" />
      <p className="splash-brand">Celia</p>
      <p className="splash-tagline">{ar ? "تجربة طعام أذكى" : "A smarter dining experience"}</p>
      {onRetry && <p className="splash-tagline">{ar ? "تعذّر فتح صفحة المطعم" : "Could not open the restaurant."}</p>}
      {!onRetry && <span className="splash-loader" />}
      {onRetry && <button className="primary-btn" onClick={onRetry}>{ar ? "أعد المحاولة" : "Try again"}</button>}
      {!onRetry && <small>{ar ? "جارٍ تحميل المساعد الذكي…" : "Loading your dining assistant…"}</small>}
    </main>
  );
}


