import { useEffect, useState } from "react";
import type { MenuItem } from "./types/menu";
import { getMenu, getOrderWebSocketUrl } from "./services/api";
import { CustomerApp } from "./features/customer/CustomerApp";
import { AdminApp } from "./features/admin/AdminApp";
import type { Lang } from "./components/Brand";

export default function App() {
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [dark, setDark] = useState(() => localStorage.getItem("celia-theme") === "dark");
  const [lang, setLang] = useState<Lang>(
    () => (localStorage.getItem("celia-lang") as Lang) || "en",
  );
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
    getMenu()
      .then((items) => {
        if (items.length > 0) setMenuItems(items);
      })
      .catch((error) => {
        console.error("Unable to load the menu from the backend.", error);
      });
  }, []);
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
  return isAdmin ? (
    <AdminApp {...{ lang, setLang, dark, setDark, menuItems }} />
  ) : (
    <CustomerApp {...{ lang, setLang, dark, setDark, menuItems }} />
  );
}


