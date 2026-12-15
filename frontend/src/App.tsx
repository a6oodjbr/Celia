import { useEffect, useState } from "react";
import { menuItems as fallbackMenuItems, type MenuItem } from "./data/mockData";
import { getMenu } from "./services/api";
import { CustomerApp } from "./features/customer/CustomerApp";
import { AdminApp } from "./features/admin/AdminApp";
import type { Lang } from "./components/Brand";

export default function App() {
  const [menuItems, setMenuItems] = useState<MenuItem[]>(fallbackMenuItems);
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
      .catch(() => {
        // Keep the local preview data visible while the backend is offline.
      });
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


