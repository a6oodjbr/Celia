import { replyLocalizer, recommendationMessage, matchesSuggestion } from "./recommendations";
import RecommendationCarousel from "./RecommendationCarousel";
import CustomizationGroup from "./CustomizationGroup";
import DatePicker from "../../components/DatePicker";
import { Language, useText, normalizeDigits, translate, categoryLabel, useMenuName } from "../../language";
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { MenuItem } from "../../dtos/menu";
import { restoreCustomer, signOutCustomer, tableToken, addFavorite, askLily as askLilyApi, cancelOrder, getFavorites, getOrderHistory, getOrderWebSocketUrl, removeFavorite, signInCustomer, signUpCustomer, submitOrder, updateOrder, type CustomerOrder, type CustomerProfile } from "../../services/api";
import { playNotificationSound } from "../../services/notifications";



type ChatMessage = {
  from: "lily" | "user";
  dishes?: MenuItem[];
  text: string;
};

type CartLine = {
  id: string;
  itemId: number;
  quantity: number;
  customizations: Record<string, string[]>;
};

const guestKey = () => "guest-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
const isFunnySpecial = (category: string) => category.trim().toLowerCase() === "funny specials";

const defaultCustomizationSelections = (item: MenuItem) =>
  (item.customizations ?? []).reduce<Record<string, string[]>>((result, group) => {
    result[group.id] = group.options.filter((option) => option.default).map((option) => option.id);
    return result;
  }, {});

const customizationNames = (item: MenuItem, choices: Record<string, string[]>) =>
  Object.entries(choices).flatMap(([key, ids]) => ids.map(id =>
    item.customizations?.find(group => group.id === key)?.options.find(option => option.id === id)?.name || id));

const customizationPrice = (item: MenuItem, selections: Record<string, string[]>) =>
  Object.values(selections).flat().reduce((total, optionId) => {
    const option = item.customizations?.flatMap((group) => group.options).find((entry) => entry.id === optionId);
    return total + (option?.priceDelta || 0);
  }, 0);

const roundedPrice = (price: number) => Math.round(price);

const initialsFor = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "G";
const maskPhone = (phone: string) => phone.length > 4 ? `${"•".repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}` : phone;

const renderMarkdownInline = (value: string, keyPrefix: string): ReactNode[] => {
  const tokenPattern = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;
  const parts = value.split(tokenPattern);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("[") && part.includes("](")) {
      const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      return match ? (
        <a key={key} href={match[2]} target="_blank" rel="noreferrer">
          {match[1]}
        </a>
      ) : part;
    }
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
};

function MarkdownMessage({ source }: { source: string }) {
  const isArabic = /[\u0600-\u06ff]/.test(source);
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let quote: string[] = [];
  let code: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(
        <p key={`paragraph-${blocks.length}`}>
          {renderMarkdownInline(paragraph.join(" "), `paragraph-${blocks.length}`)}
        </p>,
      );
      paragraph = [];
    }
  };
  const flushList = () => {
    if (!list) return;
    const List = list.ordered ? "ol" : "ul";
    blocks.push(
      <List key={`list-${blocks.length}`}>
        {list.items.map((item, index) => (
          <li key={index}>{renderMarkdownInline(item, `list-${blocks.length}-${index}`)}</li>
        ))}
      </List>,
    );
    list = null;
  };
  const flushQuote = () => {
    if (!quote.length) return;
    blocks.push(
      <blockquote key={`quote-${blocks.length}`}>
        {renderMarkdownInline(quote.join(" "), `quote-${blocks.length}`)}
      </blockquote>,
    );
    quote = [];
  };

  lines.forEach((line) => {
    if (line.trim().startsWith("```")) {
      flushParagraph();
      flushList();
      flushQuote();
      if (code) {
        blocks.push(<pre key={`code-${blocks.length}`}><code>{(code as string[]).join("\n")}</code></pre>);
        code = null;
      } else {
        code = [];
      }
      return;
    }
    if (code) {
      code.push(line);
      return;
    }
    const heading = line.match(/^\s*(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      flushQuote();
      const content = renderMarkdownInline(heading[2], `heading-${blocks.length}`);
      const Heading = `h${heading[1].length}` as keyof React.JSX.IntrinsicElements;
      blocks.push(<Heading key={`heading-${blocks.length}`}>{content}</Heading>);
      return;
    }
    const listItem = line.match(/^\s*([-*+]\s+|\d+[.)]\s+)(.+)$/);
    if (listItem) {
      flushParagraph();
      flushQuote();
      const ordered = /^\d/.test(listItem[1]);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push(listItem[2]);
      return;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      flushList();
      quote.push(line.replace(/^\s*>\s?/, ""));
      return;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      flushQuote();
      return;
    }
    flushList();
    flushQuote();
    paragraph.push(line.trim());
  });

  if (code) blocks.push(<pre key={`code-${blocks.length}`}><code>{(code as string[]).join("\n")}</code></pre>);
  flushParagraph();
  flushList();
  flushQuote();
  return <div dir={isArabic ? "rtl" : "ltr"}>{blocks}</div>;
}

function CustomerOrderAccordion({
  order,
  menuItems,
  expanded,
  onToggle,
  onModify,
  onCancel,
}: {
  order: CustomerOrder;
  menuItems: MenuItem[];
  expanded: boolean;
  onToggle: () => void;
  onModify: () => void;
  onCancel: () => void;
}) {
  const t = useText();
  const lang = useContext(Language);
  const menuName = useMenuName(menuItems);
  const steps = ["sent", "confirmed", "preparing", "ready", "completed"];
  const currentStep = steps.indexOf(order.status);
  const total = order.order_items.reduce((sum, item) => sum + (menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0) * item.quantity, 0);
  const title = order.order_items.map((item) => menuName(item.name)).join(", ");
  return (
    <div className={`customer-order-accordion ${expanded ? "expanded" : ""}`}>
      <button aria-expanded={expanded} className="customer-order-accordion-head" onClick={onToggle}>
        <span className="customer-order-accordion-title">{title || "Order"}</span>
        <small>#{order.id.slice(0, 8).toUpperCase()}</small>
        <strong>{t(order.status[0].toUpperCase() + order.status.slice(1))}</strong>
        <Icon name="chevron" size={16} />
      </button>
      <div inert={!expanded} className={`customer-order-accordion-body ${expanded ? "open" : ""}`}>
          {order.status !== "cancelled" && <>
            <div className="order-progress">{steps.map((step, index) => <i key={step} className={index < currentStep ? "done" : index === currentStep ? "active" : ""}></i>)}</div>
            <div className="progress-labels"><span>{t("Sent")}</span><span>{t("Confirmed")}</span><span>{t("Preparing")}</span><span>{t("Ready")}</span><span>{t("Completed")}</span></div>
          </>}
          {order.table_number && <p>{t("Table")} {order.table_number}</p>}
          {order.estimated_minutes && ["confirmed","preparing"].includes(order.status) && <p>
            {order.auto_ready_at ? <>{t("Ready at")} <bdi>{new Date(order.auto_ready_at).toLocaleTimeString(lang, {hour:"numeric", minute:"2-digit"})}</bdi></>
              : <>{t("Estimated minutes")} · {order.estimated_minutes}</>}
          </p>}
          <div className="customer-order-lines">
            {order.order_items.map((item) => {
              const itemPrice = menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0;
              return <div key={item.id ?? item.name}><span>{menuName(item.name)} × {item.quantity}<b>$ {(itemPrice * item.quantity).toFixed(2)}</b></span><small>{item.customizations?.map(t).join(", ") || t("No customizations")}</small></div>;
            })}
          </div>
          <div className="customer-order-total"><span>{t("Total")}</span><b>$ {total.toFixed(2)}</b></div>
          <div className="order-actions">
            <button disabled={order.status !== "sent"} onClick={onModify}>{t("Modify order")}</button>
            <button className="danger" disabled={order.status !== "sent"} onClick={onCancel}>{t("Cancel order")}</button>
          </div>
      </div>
    </div>
  );
}

function LilyAvatar() {
  return <img className="lily-avatar" src={import.meta.env.BASE_URL + "lily-avatar.webp"} alt="" />;
}

export function CustomerApp({
  table,
  lang,
  setLang,
  dark,
  setDark,
  menuItems,
}: {
  table: number;
  lang: Lang;
  setLang: (l: Lang) => void;
  dark: boolean;
  setDark: (v: boolean) => void;
  menuItems: MenuItem[];
}) {
  const t = useText();
  const [placing, setPlacing] = useState(false);
  const [notes, setNotes] = useState("");
  const [submittedId, setSubmittedId] = useState("");
  const menuItemsRef = useRef(menuItems);
  useEffect(() => { menuItemsRef.current = menuItems; }, [menuItems]);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MenuItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(true);
  const [authMode, setAuthMode] = useState<"choice" | "signin" | "signup" | "guest">("choice");
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [restoring, setRestoring] = useState(() => Boolean(sessionStorage.getItem("celia-session")));
  const [guestName, setGuestName] = useState("");
  const [authForm, setAuthForm] = useState({ name: "", phone: "", birth_date: "" });
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authGreeting, setAuthGreeting] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [quickFilter, setQuickFilter] = useState("");
  const [popularOnly, setPopularOnly] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [page, setPage] = useState(1);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersTab, setOrdersTab] = useState<"current" | "previous">("current");
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [menuTab, setMenuTab] = useState<"menu" | "favorites">("menu");
  const [customerNavOpen, setCustomerNavOpen] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [orderNotification, setOrderNotification] = useState<CustomerOrder | null>(null);
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const greeting =
        lang === "ar"
          ? "مرحباً، أنا ليلي. أساعدك في اختيار وجبتك—اسألني عن البرغر، الخيارات من دون جبن، المشروبات أو أطباق اليوم."
          : "Hi, I’m Lily! Let me help you find something delicious. What are you craving today?";
  const localizeReply = useMemo(() => replyLocalizer(menuItems, lang), [menuItems, lang]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([{from: "lily", text: greeting}]);
  const [typing, setTyping] = useState(false);
  const dishDialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) dishDialog.current?.focus({ preventScroll: true });
  }, [selected]);
  const [customizationSelections, setCustomizationSelections] = useState<Record<string, string[]>>({});
  const [guestId, setGuestId] = useState(guestKey);
  const userId = profile?.id || guestId;
  const sessionId = `table-${table}`;
  const displayName = profile?.name || guestName;
  const accountInitials = initialsFor(displayName);
  const [guestActive, setGuestActive] = useState(false);
  const hasIdentity = Boolean(profile || guestActive);

  const finishAuth = (next: CustomerProfile | null) => {
    const name = next?.name || guestName.trim() || "guest";
    setGuestActive(!next);
    setProfile(next);
    if (next) sessionStorage.setItem("celia-session", next.token);
    setAuthForm({name:"",phone:"",birth_date:""});
    setAuthGreeting(name);
    setLoginOpen(false);
    setAuthMode("choice");
    setAuthError("");
  };
  const submitAuth = async () => {
    setAuthError("");
    setAuthLoading(true);
    try {
      const next = authMode === "signup"
        ? await signUpCustomer(authForm)
        : await signInCustomer({ phone: authForm.phone, birth_date: authForm.birth_date });
      finishAuth(next);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message.replace(/^API request failed \(\d+\)$/, "Unable to complete that request.") : "Unable to complete that request.");
    } finally { setAuthLoading(false); }
  };
  const signOut = () => {
    setFavoriteIds([]); setMenuTab('menu');
    chatEpoch.current++; setTyping(false);
    setSubmittedId(""); setExpandedOrderId(null); setOrdersTab("current");
    setGuestActive(false);
    setGuestId(guestKey());
    setCart([]); setOrders([]); setEditingOrderId(null); setConfirmed(false);
    setNotes(""); setOrderNotification(null); setChatOpen(false);
    setChatMessages(messages => messages.slice(0, 1));
    setAuthForm({name:"",phone:"",birth_date:""});
    setProfile(null);
    setGuestName("");
    const token = sessionStorage.getItem("celia-session");
    sessionStorage.removeItem("celia-session");
    if (token) void signOutCustomer(token).catch(console.error);
    setLoginOpen(true);
    setCartOpen(false); setOrdersOpen(false); setSelected(null); setEditingLineId(null);
    setAuthMode("choice");
    setAuthGreeting("");
  };
  useEffect(() => {
    // Older versions cached an unverified profile in this tab.
    sessionStorage.removeItem("celia-customer");
    const token = sessionStorage.getItem("celia-session");
    if (!token) return;
    let disposed = false;
    let checking = false;
    const verify = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        const current = await restoreCustomer(token);
        if (disposed || sessionStorage.getItem("celia-session") !== token) return;
        if (!current) {
          signOut();
          return;
        }
        setProfile(current);
        setAuthGreeting(current.name);
        if (restoring) setLoginOpen(false);
      } catch {
        // Never restore a cached identity when verification is unavailable.
        if (!disposed && restoring) sessionStorage.removeItem("celia-session");
      } finally {
        checking = false;
        if (!disposed) setRestoring(false);
      }
    };
    if (restoring || loginOpen) void verify();
    window.addEventListener("focus", verify);
    window.addEventListener("pageshow", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      disposed = true;
      window.removeEventListener("focus", verify);
      window.removeEventListener("pageshow", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [profile?.token, restoring, loginOpen]);

  const orderRevision = useRef(0);
  const favoriteRevision = useRef(0);
  const refreshOrders = async (showLoading = true) => {
    const revision = ++orderRevision.current;
    if (showLoading) setOrdersLoading(true);
    try {
      const history = await getOrderHistory(userId);
      if (revision === orderRevision.current) setOrders(history);
      return history;
    } catch (error) {
      console.error(error);
      return [] as CustomerOrder[];
    } finally {
      if (showLoading) setOrdersLoading(false);
    }
  };
  const refreshFavorites = async () => {
    if (!profile) return;
    try {
      const revision = favoriteRevision.current;
      const ids = await getFavorites(userId);
      if (revision !== favoriteRevision.current) return;
      setFavoriteIds(menuItemsRef.current.filter((item) => item.backendId && ids.includes(item.backendId)).map((item) => item.id));
    } catch (error) {
      console.error("Unable to refresh favorites", error);
    }
  };

  useEffect(() => {
    if (!hasIdentity) return;
    void refreshOrders(); void refreshFavorites();
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let disposed = false;
    let attempts = 0;

    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl(`/api/orders/ws/${encodeURIComponent(userId)}`));
      socket.onopen = () => {
        socket?.send(tableToken);
        if (profile) socket?.send(profile.token);
        attempts = 0;
      };
      socket.onmessage = (event) => {
        if (disposed) return;
        try {
          const message = JSON.parse(event.data) as { type?: string; order?: CustomerOrder; menu_item_id?: string; action?: "added" | "removed" };
          if (message.type === "table.connected") {
            void refreshOrders(false);
            void refreshFavorites();
            return;
          }
          if (message.type === "favorite.updated" && message.menu_item_id) {
            favoriteRevision.current++;
            const item = menuItemsRef.current.find((candidate) => candidate.backendId === message.menu_item_id);
            if (item) setFavoriteIds((current) => message.action === "added"
              ? current.includes(item.id) ? current : [...current, item.id]
              : current.filter((id) => id !== item.id));
            return;
          }
          if (!(["order.updated", "order.new"].includes(message.type || "")) || !message.order) return;
          orderRevision.current++;
          const next = message.order;
          setOrderNotification(next);
          setOrders(current => [next, ...current.filter(order => order.id !== next.id)]);
          playNotificationSound(next.status === "ready" ? "ready" : "status");
        } catch (error) {
          console.error("Invalid order realtime event", error);
        }
      };
      socket.onclose = event => {
        if (disposed) return;
        if (event.code === 4401) { signOut(); return; }
        if (event.code === 4403) { location.reload(); return; }
        if (!disposed) reconnectTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts++, 30000));
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    const resume = () => {
      if (!document.hidden) void refreshOrders(false);
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      disposed = true;
      orderRevision.current++; favoriteRevision.current++;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [userId, hasIdentity, table, profile?.token]);

  useEffect(() => {
    if (!orderNotification || orderNotification.status === "ready") return;
    const timer = window.setTimeout(() => setOrderNotification(null), 7000);
    return () => window.clearTimeout(timer);
  }, [orderNotification]);

  const toggleFavorite = (item: MenuItem) => {
    favoriteRevision.current++;
    const isFavorite = favoriteIds.includes(item.id);
    setFavoriteIds((current) => isFavorite ? current.filter((id) => id !== item.id) : [...current, item.id]);
    if (!item.backendId || !profile) return;
    const request = isFavorite ? removeFavorite(userId, item.backendId) : addFavorite(userId, item.backendId);
    void request.catch(() => setFavoriteIds((current) => isFavorite ? [...current, item.id] : current.filter((id) => id !== item.id)));
  };

  useEffect(() => {
    if (!selected) {
      setCustomizationSelections({});
      return;
    }
    const existingLine = editingLineId ? cart.find((line) => line.id === editingLineId) : null;
    if (existingLine) {
      setCustomizationSelections(existingLine.customizations);
      return;
    }
    setCustomizationSelections(defaultCustomizationSelections(selected));
  }, [cart, editingLineId, selected]);

  const toggleCustomization = (groupId: string, optionId: string, singleSelect: boolean) => {
    setCustomizationSelections((current) => {
      const selectedOptions = current[groupId] ?? [];
      const nextOptions = singleSelect
        ? selectedOptions.includes(optionId) ? [] : [optionId]
        : selectedOptions.includes(optionId)
          ? selectedOptions.filter((id) => id !== optionId)
          : [...selectedOptions, optionId];
      return { ...current, [groupId]: nextOptions };
    });
  };
  const categories = useMemo(() => {
    const uniqueCategories = Array.from(
      new Set(menuItems.map((item) => item.category.trim()).filter(Boolean)),
    ).sort((a, b) => {
      if (isFunnySpecial(a)) return 1;
      if (isFunnySpecial(b)) return -1;
      return categoryLabel(a, lang).localeCompare(categoryLabel(b, lang), lang);
    });
    return ["All", ...uniqueCategories];
  }, [menuItems, lang]);
  const priceBounds = useMemo(() => {
    const prices = menuItems.map((item) => item.price).filter((price) => Number.isFinite(price));
    if (!prices.length) return { min: 0, max: 0 };
    return { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) };
  }, [menuItems]);
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    const result = menuItems.filter((item) => {
      const searchableText = [
        item.name,
        item.nameAr,
        item.descriptionAr, categoryLabel(item.category, lang),
        item.description,
        item.category,
        ...(item.ingredients ?? []),
        ...item.tags,
        ...(item.ingredients ?? []).map(value => translate(value, lang)),
        ...item.tags.map(value => translate(value, lang)),
      ].join(" ").toLowerCase();
      return (
        (menuTab === "menu" || favoriteIds.includes(item.id)) &&
        (category === "All" || item.category === category) &&
        (!search || searchableText.includes(search)) &&
        matchesSuggestion(quickFilter, searchableText, item.category) &&
        (!popularOnly || item.popular) &&
        (!minPrice || item.price >= Number(minPrice)) &&
        (!maxPrice || item.price <= Number(maxPrice))
      );
    });
    return [...result].sort((a, b) => {
      if (isFunnySpecial(a.category) && !isFunnySpecial(b.category)) return 1;
      if (!isFunnySpecial(a.category) && isFunnySpecial(b.category)) return -1;
      if (sortBy === "price-low") return a.price - b.price;
      if (sortBy === "price-high") return b.price - a.price;
      if (sortBy === "name") return lang === "ar" ? a.nameAr.localeCompare(b.nameAr, lang) : a.name.localeCompare(b.name, lang);
      return 0;
    });
  }, [lang, category, favoriteIds, maxPrice, menuItems, menuTab, minPrice, popularOnly, quickFilter, query, sortBy]);
  useEffect(() => {
    if (!categories.includes(category)) setCategory("All");
  }, [categories, category]);
  useEffect(() => {
    setPage(1);
  }, [category, maxPrice, minPrice, popularOnly, quickFilter, query, sortBy]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 16));
  const pageItems = filtered.slice((page - 1) * 16, page * 16);
  const selectedMinPrice = minPrice === "" ? priceBounds.min : Number(minPrice);
  const selectedMaxPrice = maxPrice === "" ? priceBounds.max : Number(maxPrice);
  const priceSpan = priceBounds.max - priceBounds.min || 1;
  const minPricePercent = ((selectedMinPrice - priceBounds.min) / priceSpan) * 100;
  const maxPricePercent = ((selectedMaxPrice - priceBounds.min) / priceSpan) * 100;
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => {
    const item = menuItems.find((entry) => entry.id === line.itemId);
    const customizationTotal = item ? customizationPrice(item, line.customizations) : 0;
    return sum + ((item?.price || 0) + customizationTotal) * line.quantity;
  }, 0);
  const customizationKey = (itemId: number, selections: Record<string, string[]>) =>
    `${itemId}:${JSON.stringify(Object.keys(selections).sort().reduce<Record<string, string[]>>((result, groupId) => {
      result[groupId] = [...(selections[groupId] || [])].sort();
      return result;
    }, {}))}`;
  const addToCart = (itemId: number, selections: Record<string, string[]>, quantity: number) => {
    const lineId = customizationKey(itemId, selections);
    setCart((current) => {
      const existing = current.find((line) => line.id === lineId);
      if (existing) {
        return current.map((line) => line.id === lineId
          ? { ...line, quantity: Math.min(100, line.quantity + quantity) }
          : line);
      }
      return [...current, { id: lineId, itemId, quantity: Math.min(100, quantity), customizations: selections }];
    });
  };
  const cartLinesFromChatOrder = (items: { name: string; quantity: number; customizations: string[]; menu_item_id?: string }[]): CartLine[] => {
    const lines: CartLine[] = [];
    items.forEach((orderItem) => {
      const normalizedName = String(orderItem.name || "").trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const item = menuItems.find((entry) => entry.backendId && entry.backendId === orderItem.menu_item_id) || menuItems.find((entry) => {
        const menuName = entry.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        return menuName === normalizedName;
      });
      if (!item) return;
      const selections: Record<string, string[]> = {};
      const unmatched: string[] = [];
      const customizations = Array.isArray(orderItem.customizations) ? orderItem.customizations : [];
      customizations.forEach((customization) => {
        const normalizedCustomization = String(customization).trim().toLowerCase();
        const option = (item.customizations || []).flatMap((group) => group.options.map((entry) => ({ group, entry })))
          .find(({ entry }) => entry.name.toLowerCase() === normalizedCustomization || entry.id.toLowerCase() === normalizedCustomization);
        if (option) selections[option.group.id] = [...(selections[option.group.id] ?? []), option.entry.id];
        else unmatched.push(String(customization));
      });
      if (unmatched.length) selections.chat = unmatched;
      const id = customizationKey(item.id, selections);
      const existing = lines.find((line) => line.id === id);
      if (existing) existing.quantity += Math.max(1, orderItem.quantity);
      else lines.push({ id, itemId: item.id, quantity: Math.max(1, orderItem.quantity), customizations: selections });
    });
    return lines;
  };
  const placeOrder = async () => {
    if (!count || placing) return;
    if (cart.some(line => !menuItems.some(item => item.id === line.itemId && item.available))) {
      window.alert(t("Remove unavailable items first.")); return;
    }
    setPlacing(true);
    const items = cart.flatMap((line) => {
      const item = menuItems.find((entry) => entry.id === line.itemId);
      return item ? [{ name: item.name, quantity: line.quantity, customizations: customizationNames(item, line.customizations) }] : [];
    });
    try {
      if (notes.trim()) items[0].customizations.push(notes.trim());
      const id = editingOrderId
        ? (await updateOrder(userId, editingOrderId, items)).id
        : (await submitOrder(userId, sessionId, items)).order_id;
      setSubmittedId(id || "");
      setExpandedOrderId(id || null);
      setEditingOrderId(null);
      setCart([]); setNotes("");
      void refreshOrders(false);
      setConfirmed(true);
    } catch (error) {
      console.error(error);
      window.alert(t("We could not save this order. Please try again."));
    } finally { setPlacing(false); }
  };
  const updateCartLineQuantity = (lineId: string, change: number) => {
    setCart((current) => current.flatMap((line) => {
      if (line.id !== lineId) return [line];
      const quantity = Math.min(100, Math.max(0, line.quantity + change));
      return quantity ? [{ ...line, quantity }] : [];
    }));
  };
  const updateCartLine = (lineId: string, selections: Record<string, string[]>) => {
    setCart((current) => {
      const line = current.find((entry) => entry.id === lineId);
      if (!line) return current;
      const nextId = customizationKey(line.itemId, selections);
      const duplicate = current.find((entry) => entry.id === nextId && entry.id !== lineId);
      if (duplicate) {
        return current
          .filter((entry) => entry.id !== lineId)
          .map((entry) => entry.id === nextId
            ? { ...entry, quantity: Math.min(100, entry.quantity + selectedQuantity) }
            : entry);
      }
      return current.map((entry) => entry.id === lineId
        ? { ...entry, id: nextId, quantity: selectedQuantity, customizations: selections }
        : entry);
    });
  };
  const chatEpoch = useRef(0);
  const chatBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const body = chatBody.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [chatMessages, chatOpen, typing]);

  const askLily = (text: string) => {
    if (typing || !text.trim()) return;
    const epoch = chatEpoch.current;
    setChatMessages((m) => [...m, { from: "user", text }]);
    setTyping(true);
    void askLilyApi({
      user_id: userId,
      message: text,
      session_id: sessionId,
    })
      .then((response) => {
        if (epoch !== chatEpoch.current) return;
        const chatOrder = cartLinesFromChatOrder(response.order_items || []);
        if (response.order_status === "sent" && response.order_id !== submittedId) {
          setCart([]);
          setSubmittedId(response.order_id || "");
          setConfirmed(true);
        } else if (response.order_status !== "sent" && chatOrder.length) {
          setCart(chatOrder);
          setConfirmed(false);
        }
        setChatMessages((m) => [
          ...m,
          {
            from: "lily",
            ...recommendationMessage(response, menuItemsRef.current, lang),
          },
        ]);
      })
      .catch(() => {
        if (epoch !== chatEpoch.current) return;
        setChatMessages((m) => [
          ...m,
          { from: "lily", text: lang === "ar" ? "تعذّر الاتصال الآن. حاول مجدداً." : "I’m having trouble connecting right now. Please try again." },
        ]);
      })
      .finally(() => { if (epoch === chatEpoch.current) setTyping(false); });

  };
  const currentOrders = orders.filter((order) => !["completed", "cancelled"].includes(order.status));
  const previousOrders = orders.filter((order) => ["completed", "cancelled"].includes(order.status));
  const submitted = orders.find(order => order.id === submittedId);
  const activeCurrentOrder = currentOrders.find((order) => order.id === expandedOrderId);
  const cancelCustomerOrder = async (order: CustomerOrder) => {
    try {
      await cancelOrder(userId, order.id);
      setOrders((current) => current.map((entry) => entry.id === order.id ? { ...entry, status: "cancelled" } : entry));
    } catch (error) {
      console.error("Unable to cancel order", error);
      window.alert(t("Unable to update this order.")); void refreshOrders(false);
    }
  };
  if (restoring) return <main className="pin-screen" role="status">{t("Please wait…")}</main>;
  return (
    <div className="customer-shell">
      {customerNavOpen && <button className="customer-nav-backdrop" aria-label={t("Close navigation")} onClick={() => setCustomerNavOpen(false)} />}
      <header className="customer-header">
        <div className="customer-header-mobile-actions">
          <button className="customer-mobile-menu" aria-label={t("Open navigation")} onClick={() => setCustomerNavOpen(true)}><Icon name="menu" size={21} /></button>
          <button className="customer-mobile-theme" aria-label={t("Toggle color mode")} onClick={() => setDark(!dark)}><Icon name={dark ? "sun" : "moon"} size={18} /></button>
          <button className="bag-btn header-bag" onClick={() => setCartOpen(true)} aria-label={t("Open order")}><Icon name="bag" /><b>{count}</b></button>
        </div>
        <Logo />
        <nav className="customer-nav">
          <button className={`nav-link ${menuTab === "favorites" ? "active" : ""}`} onClick={() => { setQuery(""); setCategory("All"); setPopularOnly(false); setQuickFilter(""); setMinPrice(""); setMaxPrice(""); setPage(1); setMenuTab("favorites"); setCustomerNavOpen(false); }}>{t("Favorites")}{favoriteIds.length ? ` (${favoriteIds.length})` : ""}</button>
          <button className={`nav-link ${menuTab === "menu" ? "active" : ""}`} onClick={() => { setMenuTab("menu"); setCustomerNavOpen(false); }}>{lang === "ar" ? "القائمة" : "Menu"}</button>
           <button className="nav-link" onClick={() => { setOrdersOpen(true); setCustomerNavOpen(false); }}>
            {lang === "ar" ? "طلباتي" : "My orders"}
          </button>
        </nav>
        <div className="header-actions">
          <span className="table-pill">
            <i></i>
            {lang === "ar" ? "طاولة" : "Table"} {table}
          </span>
          <UtilityButtons {...{ lang, setLang, dark, setDark }} />
          <button className="bag-btn desktop-header-bag" onClick={() => setCartOpen(true)} aria-label={t("Open order")}><Icon name="bag" /><b>{count}</b></button>
          <button className="account-dot" onClick={() => setLoginOpen(true)} aria-label={displayName ? t("Account for") + " " + displayName : t("Open account")} title={displayName || t("Account")}>
            {accountInitials}
          </button>
        </div>
      </header>
      {customerNavOpen && <aside className="customer-mobile-drawer">
        <button className="nav-link" onClick={() => {setLoginOpen(true); setCustomerNavOpen(false)}}>{displayName} · {t("Table")} {table}</button>
        <div className="customer-mobile-utilities"><button className="lang-btn" onClick={() => setLang(lang === "en" ? "ar" : "en")}><Icon name="globe" size={17} />{lang === "en" ? "ع" : "EN"}</button></div>
        <button className={`nav-link ${menuTab === "favorites" ? "active" : ""}`} onClick={() => { setQuery(""); setCategory("All"); setPopularOnly(false); setQuickFilter(""); setMinPrice(""); setMaxPrice(""); setPage(1); setMenuTab("favorites"); setCustomerNavOpen(false); }}>{t("Favorites")}{favoriteIds.length ? ` (${favoriteIds.length})` : ""}</button>
        <button className={`nav-link ${menuTab === "menu" ? "active" : ""}`} onClick={() => { setMenuTab("menu"); setCustomerNavOpen(false); }}>{lang === "ar" ? "القائمة" : "Menu"}</button>
        <button className="nav-link" onClick={() => { setOrdersOpen(true); setCustomerNavOpen(false); }}>{lang === "ar" ? "طلباتي" : "My orders"}</button>
      </aside>}

      {orderNotification && (
        <div className="order-notification">
          <span>
            {orderNotification.table_number ? t("Table") + " " + orderNotification.table_number + " · " : ""}
            <bdi>#{orderNotification.id.slice(0, 8)}</bdi> · {t(orderNotification.status[0].toUpperCase() + orderNotification.status.slice(1))}
            {orderNotification.estimated_minutes && ["confirmed", "preparing"].includes(orderNotification.status)
              ? " · " + orderNotification.estimated_minutes + " " + t("minutes") : ""}
          </span>
          <button type="button" aria-label={t("Close notification")} onClick={() => setOrderNotification(null)}><Icon name="close" size={16} /></button>
        </div>
      )}

      <main className="customer-main">
        {menuTab === "menu" && <>
        <section className="welcome">
          <div>
            {authGreeting && <p className="customer-greeting">{lang === "ar" ? "أهلاً بك، " : "Welcome, "}{authGreeting}</p>}
            <p className="eyebrow">
              {lang === "ar" ? `مساء الخير · الطاولة ${table}` : `GOOD EVENING · TABLE ${table}`}
            </p>
            <h1>
              {lang === "ar" ? (
                <>
                  ماذا ترغب في
                  <br />
                  <em>تذوّقه اليوم؟</em>
                </>
              ) : (
                <>
                  What would you love
                  <br />
                  to <em>taste today?</em>
                </>
              )}
            </h1>
            <p>
              {lang === "ar"
                ? "نكهات موسمية، مكونات مدروسة، ولحظات مصنوعة بذكاء."
                : "Seasonal flavors, thoughtful ingredients, and moments made a little smarter."}
            </p>
          </div>
        </section>

        <section className="discover-row">
          <label className="search-box">
            <Icon name="search" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === "ar" ? "ابحث عن طبق أو مكوّن..." : "Search dishes, ingredients..."
              }
            />

          </label>
          <button className="filter-button" onClick={() => setFiltersOpen((open) => !open)}>
            <Icon name="filter" size={16} />
            {lang === "ar" ? "الفلاتر" : "Filters"}
          </button>
        </section>

        {filtersOpen && (
          <div className="filter-panel">
            <label>
              <span>{lang === "ar" ? "الفئة" : "Category"}</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {categories.map((itemCategory) => (
                  <option value={itemCategory} key={itemCategory}>{categoryLabel(itemCategory, lang)}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{lang === "ar" ? "ترتيب حسب" : "Sort by"}</span>
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                <option value="default">{lang === "ar" ? "موصى به" : "Recommended"}</option>
                <option value="name">{lang === "ar" ? "الاسم" : "Name"}</option>
                <option value="price-low">{lang === "ar" ? "السعر: من الأقل إلى الأعلى" : "Price: low to high"}</option>
                <option value="price-high">{lang === "ar" ? "السعر: من الأعلى إلى الأقل" : "Price: high to low"}</option>
              </select>
            </label>
            <label>
              <span>{lang === "ar" ? "نطاق السعر ($)" : "Price range ($)"}</span>
              <div className="price-range-control">
                <div className="price-range-values">
                  <span>$ {roundedPrice(minPrice === "" ? priceBounds.min : Number(minPrice))}</span>
                  <span>$ {roundedPrice(maxPrice === "" ? priceBounds.max : Number(maxPrice))}</span>
                </div>
                <div
                  className="price-range-track"
                  dir="ltr"
                >
                  <span
                    className="price-range-active"
                    style={{ left: `${minPricePercent}%`, right: `${100 - maxPricePercent}%` }}
                  />
                  <input
                    className="price-range-thumb price-range-min"
                    type="range"
                    min={priceBounds.min}
                    max={priceBounds.max}
                    value={minPrice === "" ? priceBounds.min : minPrice}
                    aria-label={lang === "ar" ? "الحد الأدنى للسعر" : "Minimum price"}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      const currentMax = maxPrice === "" ? priceBounds.max : Number(maxPrice);
                      setMinPrice(String(Math.min(value, currentMax)));
                    }}
                  />
                  <input
                    className="price-range-thumb price-range-max"
                    type="range"
                    min={priceBounds.min}
                    max={priceBounds.max}
                    value={maxPrice === "" ? priceBounds.max : maxPrice}
                    aria-label={lang === "ar" ? "الحد الأقصى للسعر" : "Maximum price"}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      const currentMin = minPrice === "" ? priceBounds.min : Number(minPrice);
                      setMaxPrice(String(Math.max(value, currentMin)));
                    }}
                  />
                </div>
              </div>
            </label>
            <label>{lang === "ar" ? "اقتراحات" : "Suggestions"}
              <select value={quickFilter} onChange={event => setQuickFilter(event.target.value)}>
                <option value="">{t("All")}</option>
                <option value="burgers">{lang === "ar" ? "برغر" : "Burgers"}</option>
                <option value="drinks">{lang === "ar" ? "مشروبات" : "Drinks"}</option>
                <option value="cheese">{lang === "ar" ? "بدون جبن مذكور" : "No cheese listed"}</option>
              </select>
            </label>
            <label className="filter-checkbox">
              <input type="checkbox" checked={popularOnly} onChange={(event) => setPopularOnly(event.target.checked)} />
              <span>{lang === "ar" ? "العناصر الأكثر طلباً فقط" : "Popular items only"}</span>
            </label>
            <button
              type="button"
              className="filter-reset"
              onClick={() => {
                setCategory("All");
                setPopularOnly(false);
                setQuickFilter("");
                setMinPrice("");
                setMaxPrice("");
                setSortBy("default");
              }}
            >
              {lang === "ar" ? "مسح الفلاتر" : "Clear filters"}
            </button>
          </div>
        )}

        <div className="category-tabs">
          {categories.map((c) => (
            <button
              key={c}
              className={category === c ? "active" : ""}
              onClick={() => setCategory(c)}
            >
              {categoryLabel(c, lang)}
            </button>
          ))}
        </div>

        </>}

        <section className="section-heading">
          <div>
            <p className="eyebrow">{lang === "ar" ? "مختارة لك" : "CURATED FOR YOU"}</p>
            <h2>{menuTab === "favorites" ? t("Favorites") : lang === "ar" ? "أطباق مميزة" : "Celia signatures"}</h2>
          </div>
          <span>
            {filtered.length} {lang === "ar" ? "أطباق" : "dishes"}
          </span>
        </section>

        <div className="menu-grid">
          {pageItems.map((item, index) => (
            <article
              className={`food-card ${index === 0 ? "featured" : ""} ${!item.available ? "unavailable" : ""}`}
              key={item.id}
              onClick={() => {
                if (item.available) {
                  setEditingLineId(null);
                  setSelectedQuantity(1);
                  setSelected(item);
                }
              }}
              role="button"
              tabIndex={item.available ? 0 : -1}
              onKeyDown={(event) => {
                if (event.target === event.currentTarget && item.available && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  setEditingLineId(null);
                  setSelectedQuantity(1);
                  setSelected(item);
                }
              }}
            >
              <button aria-pressed={favoriteIds.includes(item.id)} className={`heart-btn ${favoriteIds.includes(item.id) ? "active" : ""}`} onClick={(event) => {
                event.stopPropagation();
                toggleFavorite(item);
              }} aria-label={t(favoriteIds.includes(item.id) ? "Remove from favorites" : "Add to favorites")}>
                <Icon name="heart" size={18} />
              </button>
              <div
                className="food-img"
                style={{
                  backgroundImage: `linear-gradient(180deg, transparent 55%, rgba(31,19,22,.18)), url("${item.image}")`,
                }}
              >
                {item.tags[0] && <span className="food-tag">{t(item.tags[0])}</span>}
                {!item.available && (
                  <span className="sold-out">{lang === "ar" ? "نفدت الكمية" : "Sold out"}</span>
                )}
              </div>
              <div className="food-info">
                <div className="food-meta">
                  <span>
                    {categoryLabel(item.category, lang)}
                  </span>
                  {item.calories ? <span>{item.calories} {t("kcal")}</span> : null}
                  {item.popular ? <span className="popular-meta">{t("Popular")}</span> : null}
                </div>
                <h3>{lang === "ar" ? item.nameAr : item.name}</h3>
                <p>{lang === "ar" ? item.descriptionAr : item.description}</p>
                {lang !== "ar" && item.ingredients?.length ? (
                  <p className="food-ingredients">
                    {item.ingredients.slice(0, 4).join(" | ")}
                  </p>
                ) : null}
                {item.tags.length > 1 ? (
                  <div className="food-tags">
                    {item.tags.slice(1, 4).map((tag) => (
                      <span key={tag}>{t(tag)}</span>
                    ))}
                  </div>
                ) : null}
                {item.customizations?.length ? (
                  <small className="customization-note">{t("Customizable")}</small>
                ) : null}
                <div className="food-bottom">
                  <strong>$ {roundedPrice(item.price)}</strong>
                  <button
                    disabled={!item.available}
                    onClick={(event) => {
                      event.stopPropagation();
                      setEditingLineId(null);
                      setSelectedQuantity(1);
                      setSelected(item);
                    }}
                  >
                    <Icon name="plus" size={18} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
        {pageCount > 1 && (
          <nav className="menu-pagination" aria-label={lang === "ar" ? "صفحات القائمة" : "Menu pages"}>
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              {lang === "ar" ? "السابق" : "Previous"}
            </button>
            {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
              <button
                type="button"
                className={page === pageNumber ? "active" : ""}
                aria-current={page === pageNumber ? "page" : undefined}
                key={pageNumber}
                onClick={() => setPage(pageNumber)}
              >
                {pageNumber}
              </button>
            ))}
            <button
              type="button"
              disabled={page === pageCount}
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            >
              {lang === "ar" ? "التالي" : "Next"}
            </button>
          </nav>
        )}
      </main>

      <button className="lily-button" aria-label={lang === "ar" ? "اسأل ليلي" : "Ask Lily"} aria-expanded={chatOpen} onClick={() => setChatOpen(!chatOpen)}>
        <LilyAvatar />
        <b>{lang === "ar" ? "اسأل ليلي" : "Ask Lily"}</b>
        <small>{lang === "ar" ? "مساعدتك الذكية" : "Your dining assistant"}</small>
      </button>

      {selected && (
        <div className="modal-layer" onMouseDown={() => setSelected(null)}>
          <div className="customization-modal customer-customization" role="dialog" aria-modal="true"
            ref={dishDialog} tabIndex={-1} aria-labelledby="dish-title" onMouseDown={e => e.stopPropagation()}
            onKeyDown={e => { if (e.key === "Escape") setSelected(null); }}>
            <img src={selected.image} alt={lang === "ar" ? selected.nameAr : selected.name} />
            <div>
              <p className="eyebrow">{t("CUSTOMIZE ITEM")}</p>
              <h3 id="dish-title">{lang === "ar" ? selected.nameAr : selected.name}</h3>
              <details>
              <summary>{t("Dish details")}{selected.calories ? " · " + selected.calories + " " + t("kcal") : ""}</summary>
              <p>{lang === "ar" ? selected.descriptionAr : selected.description}</p>
              <div className="item-metadata">
                <span><b>{t("Category")}</b>{categoryLabel(selected.category, lang)}</span>
                {selected.calories ? <span><b>{t("Calories")}</b>{selected.calories} {t("kcal")}</span> : null}
                {selected.popular ? <span><b>{t("Popularity")}</b>{t("Popular choice")}</span> : null}
              </div>
              {selected.ingredients?.length ? (
                <div className="item-detail-section">
                  <b>{t("Ingredients")}</b>
                  <p dir="auto">{selected.ingredients.map(t).join(" | ")}</p>
                </div>
              ) : null}
              {selected.tags?.length ? (
                <div className="item-detail-section">
                  <b>{t("Tags")}</b>
                  <div className="food-tags">
                    {selected.tags.map((tag) => <span key={tag}>{t(tag)}</span>)}
                  </div>
                </div>
              ) : null}
              </details>
              {selected.customizations?.length ? (
                selected.customizations.map(group => (
                  <CustomizationGroup key={group.id} group={group} lang={lang}
                    choices={customizationSelections[group.id] ?? []}
                    onToggle={id => toggleCustomization(group.id, id, group.maxSelections === 1)} />
                ))
              ) : (
                <p className="no-customizations">{t("No customizations available for this item.")}</p>
              )}
              <label className="notes">
                <span>{lang === "ar" ? "تعليمات خاصة" : "Special instructions"}</span>
                <textarea value={customizationSelections.note?.[0] || ""} onChange={event => setCustomizationSelections({...customizationSelections, note: event.target.value ? [event.target.value] : []})}
                  placeholder={
                    lang === "ar" ? "أي حساسية أو طلبات؟" : "Allergies or special requests?"
                  }
                />
              </label>
              <div className="customization-actions">
                <button type="button" onClick={() => setSelected(null)}>{t("Cancel")}</button>
                <label className="modal-quantity">
                  <span>{lang === "ar" ? "الكمية" : "Quantity"}</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={selectedQuantity}
                    onChange={(event) =>
                      setSelectedQuantity(Math.min(100, Math.max(1, Number(event.target.value) || 1)))
                    }
                  />
                </label>
                <button
                  className="primary-small"
                  disabled={selected.customizations?.some(group => {
                    const n = customizationSelections[group.id]?.length ?? 0;
                    return n < Math.max(group.required ? 1 : 0, group.minSelections || 0) || (group.maxSelections != null && n > group.maxSelections);
                  })}
                  onClick={() => {
                    if (editingLineId) {
                      updateCartLine(editingLineId, customizationSelections);
                    } else {
                      setConfirmed(false);
                      addToCart(selected.id, customizationSelections, selectedQuantity);
                    }
                    setEditingLineId(null);
                    setSelectedQuantity(1);
                    setSelected(null);
                    setCartOpen(true);
                  }}
                >
                  {editingLineId
                    ? lang === "ar" ? "تم" : "Done"
                    : lang === "ar" ? "أضف إلى الطلب" : "Add to order"} <span>$ {roundedPrice((selected.price + customizationPrice(selected, customizationSelections)) * selectedQuantity)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {cartOpen && (
        <div className="drawer-layer" onMouseDown={() => {setConfirmed(false); setCartOpen(false)}}>
          <aside className="cart-drawer" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">{t("Table")} {table}</p>
                <h2>{t(confirmed ? "Order sent" : "Your order")}</h2>
              </div>
              <button onClick={() => {setConfirmed(false); setCartOpen(false)}}>
                <Icon name="close" />
              </button>
            </div>
            {confirmed ? (
              <div className="confirmation">
                <span>✓</span>
                <h3>{lang === "ar" ? "شكراً لك، " : "Thank you, "}{displayName}</h3>
                <p>{submitted && submitted.status !== "sent" ? t(submitted.status[0].toUpperCase() + submitted.status.slice(1)) : t("Your order has been sent and is waiting for acceptance.")}</p>
                <button
                  className="primary-btn"
                   onClick={() => {
                    setOrdersTab('current'); setConfirmed(false);
                    setCart([]);
                    setCartOpen(false);
                    setOrdersOpen(true);
                  }}
                >
                  {t("Track my order")}
                </button>
              </div>
            ) : (
              <>
                {editingOrderId && <button className="text-btn" onClick={() => { setCart([]); setNotes(""); setEditingOrderId(null); setCartOpen(false); setOrdersOpen(true); }}>{t("Discard")}</button>}
                <div className="cart-items">
                  {cart.map((line) => {
                    const item = menuItems.find((x) => x.id === line.itemId);
                    if (!item) return <button key={line.id} onClick={() => updateCartLineQuantity(line.id, -100)}>{t("Remove unavailable items first.")}</button>;
                    return (
                      <div className="cart-item" key={line.id}>
                        <img src={item.image} />
                        <div>
                          <h4>{lang === "ar" ? item.nameAr : item.name}</h4>
                          <small>{customizationNames(item, line.customizations).map(t).join(", ")}</small>
                          <button
                            type="button"
                            className="cart-edit"
                            onClick={() => {
                              setCartOpen(false);
                              setEditingLineId(line.id);
                              setSelectedQuantity(line.quantity);
                              setSelected(item);
                            }}
                          >
                            {lang === "ar" ? "تعديل" : "Edit"}
                          </button>
                          <strong>$ {roundedPrice(item.price + customizationPrice(item, line.customizations))}</strong>
                        </div>
                        <div className="qty">
                          <button onClick={() => updateCartLineQuantity(line.id, -1)}>
                            <Icon name="minus" size={14} />
                          </button>
                          <b>{line.quantity}</b>
                          <button onClick={() => updateCartLineQuantity(line.id, 1)}>
                            <Icon name="plus" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <label className="notes">
                  <span>{t("Instructions for the kitchen")}</span>
                  <textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder={t("Add a note...")} />
                </label>
                <div className="bill">
                  <p>
                    <span>{t("Subtotal")}</span>
                    <b>$ {roundedPrice(total)}</b>
                  </p>
                  <p className="bill-total">
                    <span>{t("Total")}</span>
                  <b>$ {roundedPrice(total)}</b>
                  </p>
                </div>
                <button
                  className="primary-btn"
                  disabled={!count || placing}
                   onClick={() => void placeOrder()}
                >
                  {t(editingOrderId ? "Save changes" : "Place order")} <Icon name="arrow" size={18} />
                </button>
              </>
            )}
          </aside>
        </div>
      )}

      {chatOpen && (
        <aside className="chat-popup">
          <div className="chat-head">
            <LilyAvatar />
            <span>
              <b>{t("Lily")}</b>
              <small>
                <i></i>
                {lang === "ar" ? "متصلة الآن" : "Online now"}
              </small>
            </span>
            <button onClick={() => setChatOpen(false)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="chat-body" ref={chatBody}>
            <div className="chat-time">{lang === "ar" ? "اليوم، الآن" : "TODAY, NOW"}</div>
            {chatMessages.map((m, i) => (
              <div key={i}>
                <div className={`bubble ${m.from} markdown-answer`}>
                  <MarkdownMessage source={i === 0 ? greeting : m.from === "lily" ? localizeReply(m.text) : m.text} />
                </div>
                {m.dishes?.length ? <RecommendationCarousel dishes={m.dishes} lang={lang} onSelect={item => {
                  setEditingLineId(null);
                  setSelectedQuantity(1);
                  setSelected(item);
                }} /> : null}
              </div>
            ))}
            {typing && (
              <div className="typing">
                <i></i>
                <i></i>
                <i></i>
              </div>
            )}
          </div>
          <form
            className="chat-input"
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem("message") as HTMLInputElement;
              if (input.value) {
                askLily(input.value);
                input.value = "";
              }
            }}
          >
            <input
              disabled={typing} name="message"
              placeholder={lang === "ar" ? "اسأل ليلي..." : "Ask Lily anything..."}
            />
            <button disabled={typing}>
              <Icon name="send" size={18} />
            </button>
          </form>
        </aside>
      )}

      {ordersOpen && (
        <div className="modal-layer" onMouseDown={() => setOrdersOpen(false)}>
          <div className="orders-modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">{displayName}</p>
                <h2>{t("My orders")}</h2>
              </div>
              <button onClick={() => setOrdersOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="order-tabs">
              <button className={ordersTab === "current" ? "active" : ""} onClick={() => setOrdersTab("current")}>{t("Current")}</button>
              <button className={ordersTab === "previous" ? "active" : ""} onClick={() => setOrdersTab("previous")}>{t("Previous")}</button>
            </div>
            {!ordersLoading && !(ordersTab === "current" ? currentOrders : previousOrders).length && <p>{t("No orders yet")}</p>}
            {ordersLoading && (
              <div className="loading-card-grid order-loading-grid" aria-label={t("Loading orders")}>
                {Array.from({ length: 2 }, (_, index) => (
                  <article className="loading-card" key={index}>
                    <span className="skeleton skeleton-line wide" />
                    <span className="skeleton skeleton-line" />
                    <span className="skeleton skeleton-line short" />
                  </article>
                ))}
              </div>
            )}
            {ordersTab === "current" && currentOrders.map((order) => (
              <CustomerOrderAccordion
                key={order.id}
                order={order}
                menuItems={menuItems}
                expanded={order.id === activeCurrentOrder?.id}
                onToggle={() => setExpandedOrderId((current) => current === order.id ? null : order.id)}
                onModify={() => {
                  const lines = cartLinesFromChatOrder(order.order_items);
                  if (!lines.length) {window.alert(t("Unavailable")); return;}
                  setConfirmed(false); setNotes(""); setCart(lines); setEditingOrderId(order.id); setOrdersOpen(false); setCartOpen(true);
                }}
                onCancel={() => void cancelCustomerOrder(order)}
              />
            ))}
            {ordersTab === "previous" && previousOrders.map((o) => (
              <div className="history-row" key={o.id}>
                <span>
                  <b>{o.id}</b>
                  <small>{new Date(o.submitted_at).toLocaleDateString(lang)} · {o.order_items.length} {t("items")}</small>
                </span>
                <strong>{t(o.status[0].toUpperCase() + o.status.slice(1))}</strong>
                <button
                  onClick={() => {
                    const lines = cartLinesFromChatOrder(o.order_items);
                    if (!lines.length) { window.alert(t("Unavailable")); return; }
                    setConfirmed(false); setEditingOrderId(null);
                    lines.forEach(line => addToCart(line.itemId, line.customizations, line.quantity));
                    setOrdersOpen(false);
                    setCartOpen(true);
                  }}
                >
                  {t("Reorder")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {loginOpen && (
        <div className="modal-layer" onMouseDown={() => profile && setLoginOpen(false)}>
          <div className="login-modal" onMouseDown={(e) => e.stopPropagation()}>
            {hasIdentity && <button className="modal-close" onClick={() => setLoginOpen(false)}>
              <Icon name="close" />
            </button>}
            <Logo />
            <UtilityButtons {...{lang,setLang,dark,setDark}} />
            <p>{t("Table")} {table}</p>
            <p className="eyebrow">{t("WELCOME TO CELIA")}</p>
            {authMode === "choice" && hasIdentity && <>
              <p className="eyebrow">{t("YOUR CELIA ACCOUNT")}</p>
              <h2>{t(profile ? "Your account" : "Your guest visit")}</h2>
              <div className="account-summary">
                <div className="account-summary-avatar">{accountInitials}</div>
                <strong>{displayName}</strong>
                <span>{t(profile ? maskPhone(profile.phone) : "Guest account · this visit only")}</span>
              </div>
              <p>{t(profile ? "Your orders, favorites, and dining preferences are connected to this account." : "Your name is only used during this visit. Only your orders are saved.")}</p>
              <button className="primary-btn" onClick={() => { setOrdersOpen(true); setLoginOpen(false); }}>{t("View my orders")}</button>
              <button className="text-btn" onClick={signOut}>{t(profile ? "Sign out" : "Start over")}</button>
            </>}
            {authMode === "choice" && !hasIdentity && <>
              <h2>{t("How would you like to continue?")}</h2>
              <p>{t("Sign in to keep your orders and preferences together, or continue as a guest.")}</p>
              <div className="auth-choice-grid">
                <button className="primary-btn" onClick={() => setAuthMode("signin")}>{t("Sign in")}</button>
                <button className="secondary-btn" onClick={() => setAuthMode("signup")}>{t("Sign up")}</button>
                <button className="text-btn" onClick={() => setAuthMode("guest")}>{t("Continue as a guest")}</button>
              </div>
            </>}
            {authMode === "guest" && <>
              <h2>{t("Welcome, guest")}</h2>
              <p>{t("What should we call you? We only use this for this visit.")}</p>
              <input className="auth-input" autoFocus placeholder={t("Your name")} value={guestName} onChange={(e) => setGuestName(e.target.value)} />
              <button className="primary-btn" disabled={!guestName.trim()} onClick={() => finishAuth(null)}>{t("Continue")} <Icon name="arrow" size={18} /></button>
              <button className="text-btn" onClick={() => setAuthMode("choice")}>{t("Back")}</button>
            </>}
            {(authMode === "signin" || authMode === "signup") && <>
              <h2>{t(authMode === "signup" ? "Create your account" : "Welcome back")}</h2>
              <p>{t(authMode === "signup" ? "Save your orders, preferences, and allergies for next time." : "Use your phone number and birth date to continue.")}</p>
              {authMode === "signup" && <input className="auth-input" placeholder={t("Your name")} value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} />}
              <input className="auth-input" type="tel" dir="ltr" placeholder={t("Phone number")} value={authForm.phone} onChange={(e) => setAuthForm({ ...authForm, phone: normalizeDigits(e.target.value) })} />
              <DatePicker editable clearable label={t("Birth date")} value={authForm.birth_date} onChange={birth_date => setAuthForm({ ...authForm, birth_date })} />
              {authError && <p className="auth-error">{t(authError)}</p>}
              <button className="primary-btn" disabled={authLoading || !authForm.phone || !authForm.birth_date || (authMode === "signup" && !authForm.name.trim())} onClick={() => void submitAuth()}>{t(authLoading ? "Please wait…" : "Continue")} <Icon name="arrow" size={18} /></button>
              <button className="text-btn" onClick={() => { setAuthMode("choice"); setAuthError(""); }}>{t("Back")}</button>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}








