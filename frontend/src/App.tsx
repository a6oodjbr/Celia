import { useEffect, useState } from "react";
import type { MenuItem } from "./types/menu";
import { applyMenuEvent, getMenu, getOrderWebSocketUrl } from "./services/api";
import { CustomerApp } from "./features/customer/CustomerApp";
import { AdminApp } from "./features/admin/AdminApp";
import type { Lang } from "./components/Brand";

export default function App() {
  const [backendReady, setBackendReady] = useState(false);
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
          setBackendReady(true);
          setMenuLoading(false);
        }
      });
    return () => { active = false; };
  }, [menuRetry]);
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
    if (!backendReady || menuLoading || menuError) return;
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
  }, [backendReady, menuError, menuLoading]);
  // Each production/dev entry point has its own Vite mode and port. Keep the
  // pathname fallback so the default `vite` command remains useful.
  const isAdmin =
    import.meta.env.MODE === "admin" ||
    (import.meta.env.MODE !== "customer" && window.location.pathname.startsWith("/admin"));
  if (!backendReady) return <SplashScreen />;
  if (menuError) return <SplashScreen onRetry={() => setMenuRetry((attempt) => attempt + 1)} />;
  if (menuLoading) return <LoadingCards />;
  return isAdmin ? (
    <AdminApp {...{ lang, setLang, dark, setDark, menuItems }} />
  ) : (
    <CustomerApp {...{ lang, setLang, dark, setDark, menuItems }} />
  );
}

function LoadingCards() {
  return (
    <main className="loading-screen" aria-live="polite">
      <div className="loading-screen-head"><span className="skeleton skeleton-title" /><span className="skeleton skeleton-pill" /></div>
      <div className="loading-card-grid">{Array.from({ length: 6 }, (_, index) => <article className="loading-card" key={index}><span className="skeleton skeleton-image" /><span className="skeleton skeleton-line wide" /><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line short" /></article>)}</div>
    </main>
  );
}

function SplashScreen({ onRetry }: { onRetry?: () => void }) {
  return (
    <main className="splash-screen" aria-live="polite">
      <div className="splash-mark">C</div>
      <p className="splash-brand">Celia</p>
      <p className="splash-tagline">A smarter dining experience</p>
      {onRetry && <p className="splash-tagline">The menu couldn’t be loaded. Please try again.</p>}
      <span className="splash-loader" />
      {onRetry && <button className="primary-btn" onClick={onRetry}>Try again</button>}
      <small>Preparing your dining experience…</small>
    </main>
  );
}


