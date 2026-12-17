import { useEffect, useState } from "react";
import type { MenuItem } from "./types/menu";
import { API_URL, getMenu, getOrderWebSocketUrl } from "./services/api";
import { CustomerApp } from "./features/customer/CustomerApp";
import { AdminApp } from "./features/admin/AdminApp";
import type { Lang } from "./components/Brand";

export default function App() {
  const [backendReady, setBackendReady] = useState(false);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [dark, setDark] = useState(() => localStorage.getItem("celia-theme") === "dark");
  const [lang, setLang] = useState<Lang>(
    () => (localStorage.getItem("celia-lang") as Lang) || "en",
  );
  useEffect(() => {
    let active = true;
    let retryTimer = 0;
    const waitForBackend = async () => {
      try {
        const response = await fetch(`${API_URL}/health`, { cache: "no-store" });
        if (response.ok) {
          if (active) setBackendReady(true);
          return;
        }
      } catch {
        // Keep the splash visible while the backend/model is starting.
      }
      if (active) retryTimer = window.setTimeout(waitForBackend, 1000);
    };
    void waitForBackend();
    return () => { active = false; window.clearTimeout(retryTimer); };
  }, []);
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
    if (!backendReady) return;
    setMenuLoading(true);
    getMenu()
      .then((items) => {
        if (items.length > 0) setMenuItems(items);
      })
      .catch((error) => {
        console.error("Unable to load the menu from the backend.", error);
      })
      .finally(() => setMenuLoading(false));
  }, [backendReady]);
  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let disposed = false;
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl("/api/menu/ws"));
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { type?: string };
          if (message.type === "menu.updated") {
            void getMenu().then((items) => setMenuItems(items)).catch(console.error);
          }
        } catch (error) {
          console.error("Invalid menu realtime event", error);
        }
      };
      socket.onclose = () => {
        if (!disposed) reconnectTimer = window.setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);
  // Each production/dev entry point has its own Vite mode and port. Keep the
  // pathname fallback so the default `vite` command remains useful.
  const isAdmin =
    import.meta.env.MODE === "admin" ||
    (import.meta.env.MODE !== "customer" && window.location.pathname.startsWith("/admin"));
  if (!backendReady) return <SplashScreen />;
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

function SplashScreen() {
  return (
    <main className="splash-screen" aria-live="polite">
      <div className="splash-mark">C</div>
      <p className="splash-brand">Celia</p>
      <p className="splash-tagline">A smarter dining experience</p>
      <span className="splash-loader" />
      <small>Preparing your dining experience…</small>
    </main>
  );
}


