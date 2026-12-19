import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { MenuItem } from "../../types/menu";
import { addFavorite, askLily as askLilyApi, cancelOrder, getFavorites, getOrderHistory, getOrderWebSocketUrl, removeFavorite, signInCustomer, signUpCustomer, submitOrder, updateOrder, type CustomerOrder, type CustomerProfile } from "../../services/api";
import { playNotificationSound } from "../../services/notifications";

type ChatRecommendation = {
  name: string;
  description?: string;
  price?: number | string;
  image?: string;
  calories?: number;
  customizable?: boolean;
};

type ChatMessage = {
  from: "lily" | "user";
  text: string;
  recommendations?: ChatRecommendation[];
};

type CartLine = {
  id: string;
  itemId: number;
  quantity: number;
  customizations: Record<string, string[]>;
};

const categoryTranslations: Record<string, string> = {
  all: "الكل",
  pizza: "البيتزا",
  breakfast: "الفطور",
  drinks: "المشروبات",
  sandwiches: "السندويشات",
  mexican: "المطبخ المكسيكي",
  "fish & chips": "السمك والبطاطا",
  burgers: "البرغر",
  desserts: "الحلويات",
  asian: "المطبخ الآسيوي",
  steak: "شرائح اللحم",
  "fried chicken": "الدجاج المقلي",
  pasta: "المعكرونة",
  "funny specials": "الأطباق الخاصة المميزة",
  healthy: "الأطباق الصحية",
  starters: "المقبلات",
  appetizers: "المقبلات",
  mains: "الأطباق الرئيسية",
  beverages: "المشروبات",
  salads: "السلطات",
  soups: "الشوربات",
  sides: "الأطباق الجانبية",
  sandwiches: "السندويشات",
  seafood: "المأكولات البحرية",
  chicken: "الدجاج",
  beef: "اللحوم",
  vegetarian: "نباتي",
  vegan: "نباتي صرف",
  lunch: "الغداء",
  dinner: "العشاء",
  coffee: "القهوة",
  tea: "الشاي",
  cocktails: "الكوكتيلات",
  mocktails: "الموكتيلات",
  kids: "وجبات الأطفال",
  specials: "الأطباق الخاصة",
  other: "أخرى",
};

const categoryLabel = (category: string, lang: Lang) =>
  lang === "ar" ? categoryTranslations[category.trim().toLowerCase()] ?? category : category;

const isFunnySpecial = (category: string) => category.trim().toLowerCase() === "funny specials";

const defaultCustomizationSelections = (item: MenuItem) =>
  (item.customizations ?? []).reduce<Record<string, string[]>>((result, group) => {
    result[group.id] = group.options.filter((option) => option.default).map((option) => option.id);
    return result;
  }, {});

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
        blocks.push(<pre key={`code-${blocks.length}`}><code>{code.join("\n")}</code></pre>);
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
      const Heading = `h${heading[1].length}` as keyof JSX.IntrinsicElements;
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

  if (code) blocks.push(<pre key={`code-${blocks.length}`}><code>{code.join("\n")}</code></pre>);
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
  const steps = ["sent", "confirmed", "preparing", "ready", "completed"];
  const currentStep = steps.indexOf(order.status);
  const total = order.order_items.reduce((sum, item) => sum + (menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0) * item.quantity, 0);
  const title = order.order_items.map((item) => item.name).join(", ");
  return (
    <div className={`customer-order-accordion ${expanded ? "expanded" : ""}`}>
      <button className="customer-order-accordion-head" onClick={onToggle}>
        <span className="customer-order-accordion-title">{title || "Order"}</span>
        <small>#{order.id.slice(0, 8).toUpperCase()}</small>
        <strong>{order.status[0].toUpperCase() + order.status.slice(1)}</strong>
        <Icon name="chevron" size={16} />
      </button>
      <div className={`customer-order-accordion-body ${expanded ? "open" : ""}`}>
          {order.status !== "cancelled" && <>
            <div className="order-progress">{steps.map((step, index) => <i key={step} className={index < currentStep ? "done" : index === currentStep ? "active" : ""}></i>)}</div>
            <div className="progress-labels"><span>Sent</span><span>Confirmed</span><span>Preparing</span><span>Ready</span><span>Completed</span></div>
          </>}
          <div className="customer-order-lines">
            {order.order_items.map((item) => {
              const itemPrice = menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0;
              return <div key={item.id ?? item.name}><span>{item.name} × {item.quantity}<b>$ {(itemPrice * item.quantity).toFixed(2)}</b></span><small>{item.customizations?.join(", ") || "No customizations"}</small></div>;
            })}
          </div>
          <div className="customer-order-total"><span>Total</span><b>$ {total.toFixed(2)}</b></div>
          <div className="order-actions">
            <button disabled={order.status !== "sent"} onClick={onModify}>Modify order</button>
            <button className="danger" disabled={order.status !== "sent"} onClick={onCancel}>Cancel order</button>
          </div>
      </div>
    </div>
  );
}

export function CustomerApp({
  lang,
  setLang,
  dark,
  setDark,
  menuItems,
}: {
  lang: Lang;
  setLang: (l: Lang) => void;
  dark: boolean;
  setDark: (v: boolean) => void;
  menuItems: MenuItem[];
}) {
  const table = new URLSearchParams(window.location.search).get("table") || "5";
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
  const [profile, setProfile] = useState<CustomerProfile | null>(() => {
    try { return JSON.parse(sessionStorage.getItem("celia-customer") || "null") as CustomerProfile | null; } catch { return null; }
  });
  const [guestName, setGuestName] = useState("");
  const [authForm, setAuthForm] = useState({ name: "", phone: "", birth_date: "" });
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authGreeting, setAuthGreeting] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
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
  const [favoriteIds, setFavoriteIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem("celia-favorites") || "[]") as number[]; } catch { return []; }
  });
  const [orderNotification, setOrderNotification] = useState<{ message: string; persistent: boolean } | null>(null);
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      from: "lily",
      text:
        lang === "ar"
          ? "مرحباً، أنا ليلي. أساعدك في اختيار وجبتك—اسألني عن البرغر، الخيارات من دون جبن، المشروبات أو أطباق اليوم."
          : "Hi, I’m Lily! Let me help you find something delicious. What are you craving today?",
    },
  ]);
  const [typing, setTyping] = useState(false);
  const [customizationSelections, setCustomizationSelections] = useState<Record<string, string[]>>({});
  const guestId = useState(() => `guest-${crypto.randomUUID()}`)[0];
  const userId = profile?.id || guestId;
  const sessionId = `table-${table}`;
  const displayName = profile?.name || guestName;
  const accountInitials = initialsFor(displayName);
  const hasIdentity = Boolean(profile || guestName.trim());
  useEffect(() => {
    if (profile) setLoginOpen(false);
  }, [profile]);
  const finishAuth = (next: CustomerProfile | null) => {
    const name = next?.name || guestName.trim() || "guest";
    setProfile(next);
    if (next) sessionStorage.setItem("celia-customer", JSON.stringify(next));
    setAuthGreeting(`Welcome to Celia, ${name}!`);
    setOrderNotification({ message: `Welcome to Celia, ${name}!`, persistent: true });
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
    setProfile(null);
    setGuestName("");
    sessionStorage.removeItem("celia-customer");
    setAuthMode("choice");
    setAuthGreeting("");
  };
  const refreshOrders = async (showLoading = true) => {
    if (showLoading) setOrdersLoading(true);
    try {
      const history = await getOrderHistory(userId);
      setOrders(history);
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
      const ids = await getFavorites(userId);
      setFavoriteIds(menuItemsRef.current.filter((item) => item.backendId && ids.includes(item.backendId)).map((item) => item.id));
    } catch (error) {
      console.error("Unable to refresh favorites", error);
    }
  };

  useEffect(() => {
    void refreshOrders();
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let disposed = false;
    let attempts = 0;
    let connectedBefore = false;
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl(`/api/orders/ws/${encodeURIComponent(userId)}`));
      socket.onopen = () => {
        const wasReconnect = connectedBefore;
        connectedBefore = true;
        attempts = 0;
        if (wasReconnect) {
          void refreshOrders(false);
          void refreshFavorites();
        }
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { type?: string; order?: CustomerOrder; menu_item_id?: string; action?: "added" | "removed" };
          if (message.type === "favorite.updated" && message.menu_item_id) {
            const item = menuItemsRef.current.find((candidate) => candidate.backendId === message.menu_item_id);
            if (item) setFavoriteIds((current) => message.action === "added"
              ? current.includes(item.id) ? current : [...current, item.id]
              : current.filter((id) => id !== item.id));
            return;
          }
          if (!(["order.updated", "order.new"].includes(message.type || "")) || !message.order) return;
          setOrders((current) => {
            const previous = current.find((order) => order.id === message.order?.id);
            const next = message.order!;
            if (message.type === "order.new") {
              playNotificationSound("new-order");
              setOrderNotification({ message: next.status === "preparing" ? "Your order is being prepared." : "Your order has been received.", persistent: false });
              window.setTimeout(() => setOrderNotification((current) => current?.persistent ? current : null), 30000);
            } else if (previous && previous.status !== next.status) {
              const label = next.status[0].toUpperCase() + next.status.slice(1);
              const isReady = next.status === "ready";
              playNotificationSound(isReady ? "ready" : "status");
              setOrderNotification({ message: isReady ? "Your order is ready!" : `Your order is now ${label}.`, persistent: isReady });
              if (!isReady) window.setTimeout(() => setOrderNotification((current) => current?.persistent ? current : null), 5000);
            }
            return [next, ...current.filter((order) => order.id !== next.id)];
          });
        } catch (error) {
          console.error("Invalid order realtime event", error);
        }
      };
      socket.onclose = () => {
        if (!disposed) reconnectTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts++, 30000));
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [userId]);

  useEffect(() => {
    if (profile) localStorage.setItem("celia-favorites", JSON.stringify(favoriteIds));
    else localStorage.removeItem("celia-favorites");
  }, [favoriteIds, profile]);

  useEffect(() => {
    if (!profile) {
      setFavoriteIds([]);
      return;
    }
    void refreshFavorites();
  }, [profile?.id, userId]);

  const toggleFavorite = (item: MenuItem) => {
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
        ? [optionId]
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
      return a.localeCompare(b);
    });
    return ["All", ...uniqueCategories];
  }, [menuItems]);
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
        item.description,
        item.category,
        ...(item.ingredients ?? []),
        ...item.tags,
      ].join(" ").toLowerCase();
      return (
        (menuTab === "menu" || favoriteIds.includes(item.id)) &&
        (category === "All" || item.category === category) &&
        (!search || searchableText.includes(search)) &&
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
      if (sortBy === "name") return a.name.localeCompare(b.name);
      return 0;
    });
  }, [category, favoriteIds, maxPrice, menuItems, menuTab, minPrice, popularOnly, query, sortBy]);
  useEffect(() => {
    if (!categories.includes(category)) setCategory("All");
  }, [categories, category]);
  useEffect(() => {
    setPage(1);
  }, [category, maxPrice, minPrice, popularOnly, query, sortBy]);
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
      const normalizedName = String(orderItem.name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const item = menuItems.find((entry) => entry.backendId && entry.backendId === orderItem.menu_item_id) || menuItems.find((entry) => {
        const menuName = entry.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        return menuName === normalizedName || menuName.includes(normalizedName) || normalizedName.includes(menuName);
      });
      if (!item) return;
      const selections: Record<string, string[]> = {};
      const unmatched: string[] = [];
      const customizations = Array.isArray(orderItem.customizations) ? orderItem.customizations : [];
      customizations.forEach((customization) => {
        const normalizedCustomization = String(customization).trim().toLowerCase();
        const option = item.customizations.flatMap((group) => group.options.map((entry) => ({ group, entry })))
          .find(({ entry }) => entry.name.toLowerCase() === normalizedCustomization);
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
    if (!count) return;
    const items = cart.flatMap((line) => {
      const item = menuItems.find((entry) => entry.id === line.itemId);
      return item ? [{ name: item.name, quantity: line.quantity, customizations: Object.values(line.customizations).flat() }] : [];
    });
    try {
      if (editingOrderId) await updateOrder(userId, editingOrderId, items);
      else await submitOrder(userId, sessionId, items);
      setConfirmed(true);
    } catch (error) {
      console.error(error);
      window.alert("We could not save this order. Please try again.");
    }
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
            ? { ...entry, quantity: Math.min(100, entry.quantity + line.quantity) }
            : entry);
      }
      return current.map((entry) => entry.id === lineId
        ? { ...entry, id: nextId, customizations: selections }
        : entry);
    });
  };
  const askLily = (text: string) => {
    setChatMessages((m) => [...m, { from: "user", text }]);
    setTyping(true);
    void askLilyApi({
      user_id: userId,
      message: text,
      session_id: sessionId,
    })
      .then((response) => {
        const chatOrder = cartLinesFromChatOrder(response.order_items || []);
        if (response.order_status === "sent") {
          setCart([]);
          setConfirmed(true);
        } else if (chatOrder.length) {
          setCart(chatOrder);
          setConfirmed(false);
        }
        setChatMessages((m) => [
          ...m,
          {
            from: "lily",
            text: response.answer,
            recommendations: response.recommendations,
          },
        ]);
      })
      .catch(() => {
        setChatMessages((m) => [
          ...m,
          { from: "lily", text: "I?m having trouble connecting right now. Please try again." },
        ]);
      })
      .finally(() => setTyping(false));
    return;
    window.setTimeout(() => {
      setTyping(false);
      setChatMessages((m) => [
        ...m,
        {
          from: "lily",
          text:
            lang === "ar"
              ? "أرشّح لك سلمون هريسة الورد. نكهته متوازنة وهو من أطباق سيليا الأكثر طلباً."
              : "I?d recommend the Rose Harissa Salmon. It?s bright, gently spiced, and one of Celia?s most-loved dishes.",
        },
      ]);
    }, 850);
  };
  const currentOrders = orders.filter((order) => !["completed", "cancelled"].includes(order.status));
  const previousOrders = orders.filter((order) => ["completed", "cancelled"].includes(order.status));
  const activeCurrentOrder = currentOrders.find((order) => order.id === expandedOrderId);
  const cancelCustomerOrder = async (order: CustomerOrder) => {
    try {
      await cancelOrder(userId, order.id);
      setOrders((current) => current.map((entry) => entry.id === order.id ? { ...entry, status: "cancelled" } : entry));
    } catch (error) {
      console.error("Unable to cancel order", error);
    }
  };
  return (
    <div className="customer-shell">
      {customerNavOpen && <button className="customer-nav-backdrop" aria-label="Close navigation" onClick={() => setCustomerNavOpen(false)} />}
      <header className="customer-header">
        <div className="customer-header-mobile-actions">
          <button className="customer-mobile-menu" aria-label="Open navigation" onClick={() => setCustomerNavOpen(true)}><Icon name="menu" size={21} /></button>
          <button className="customer-mobile-theme" aria-label="Toggle color mode" onClick={() => setDark(!dark)}><Icon name={dark ? "sun" : "moon"} size={18} /></button>
          <button className="bag-btn header-bag" onClick={() => setCartOpen(true)} aria-label="Open order"><Icon name="bag" /><b>{count}</b></button>
        </div>
        <Logo />
        <nav className={`customer-nav ${customerNavOpen ? "open" : ""}`} onClick={(event) => {
          if ((event.target as HTMLElement).textContent?.trim() === "Menu") setMenuTab("menu");
        }}>
          <button className={`nav-link ${menuTab === "favorites" ? "active" : ""}`} onClick={() => { setMenuTab("favorites"); setCustomerNavOpen(false); }}>Favorites{favoriteIds.length ? ` (${favoriteIds.length})` : ""}</button>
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
          <button className="bag-btn desktop-header-bag" onClick={() => setCartOpen(true)} aria-label="Open order"><Icon name="bag" /><b>{count}</b></button>
          <button className="account-dot" onClick={() => setLoginOpen(true)} aria-label={displayName ? `Account for ${displayName}` : "Open account"} title={displayName || "Account"}>
            {accountInitials}
          </button>
        </div>
      </header>
      {customerNavOpen && <aside className="customer-mobile-drawer">
        <div className="customer-mobile-utilities"><button className="lang-btn" onClick={() => setLang(lang === "en" ? "ar" : "en")}><Icon name="globe" size={17} />{lang === "en" ? "ع" : "EN"}</button></div>
        <button className={`nav-link ${menuTab === "favorites" ? "active" : ""}`} onClick={() => { setMenuTab("favorites"); setCustomerNavOpen(false); }}>Favorites{favoriteIds.length ? ` (${favoriteIds.length})` : ""}</button>
        <button className={`nav-link ${menuTab === "menu" ? "active" : ""}`} onClick={() => { setMenuTab("menu"); setCustomerNavOpen(false); }}>{lang === "ar" ? "القائمة" : "Menu"}</button>
        <button className="nav-link" onClick={() => { setOrdersOpen(true); setCustomerNavOpen(false); }}>{lang === "ar" ? "طلباتي" : "My orders"}</button>
      </aside>}

      {orderNotification && (
        <div className="order-notification">
          <span>{orderNotification.message}</span>
          <button type="button" aria-label="Close notification" onClick={() => setOrderNotification(null)}><Icon name="close" size={16} /></button>
        </div>
      )}

      <main className="customer-main">
        {menuTab === "menu" && <>
        <section className="welcome">
          <div>
            {authGreeting && <p className="customer-greeting">{authGreeting}</p>}
            <p className="eyebrow">
              {lang === "ar" ? `???? ????? ? ????? ${table}` : `GOOD EVENING ? TABLE ${table}`}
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
              {false && lang === "ar"
                ? "نكهات موسمية، مكونات مدروسة، ولحظات مصنوعة بذكاء."
                : "Seasonal flavors, thoughtful ingredients, and moments made a little smarter."}
            </p>
          </div>
          <div className="ready-toast">
            <span className="ready-icon">
              <Icon name="bell" size={18} />
            </span>
            <span>
              <b>{lang === "ar" ? "طلبك السابق جاهز" : "Your last order is ready"}</b>
              <small>
                {lang === "ar" ? "رقم CL-1039 • استمتع بوجبتك" : "#CL-1039 · Enjoy your meal"}
              </small>
            </span>
            <button>
              <Icon name="close" size={16} />
            </button>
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
            <kbd>⌘ K</kbd>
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
            <h2>{menuTab === "favorites" ? "Favorites" : lang === "ar" ? "أطباق مميزة" : "Celia signatures"}</h2>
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
                if (item.available && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  setEditingLineId(null);
                  setSelectedQuantity(1);
                  setSelected(item);
                }
              }}
            >
              <button className={`heart-btn ${favoriteIds.includes(item.id) ? "active" : ""}`} onClick={(event) => {
                event.stopPropagation();
                toggleFavorite(item);
              }} aria-label={favoriteIds.includes(item.id) ? "Remove from favorites" : "Add to favorites"}>
                <Icon name="heart" size={18} />
              </button>
              <div
                className="food-img"
                style={{
                  backgroundImage: `linear-gradient(180deg, transparent 55%, rgba(31,19,22,.18)), url("${item.image}")`,
                }}
              >
                {item.tags[0] && <span className="food-tag">{item.tags[0]}</span>}
                {!item.available && (
                  <span className="sold-out">{lang === "ar" ? "نفدت الكمية" : "Sold out"}</span>
                )}
              </div>
              <div className="food-info">
                <div className="food-meta">
                  <span>
                    {categoryLabel(item.category, lang)}
                  </span>
                  {item.calories ? <span>{item.calories} kcal</span> : null}
                  {item.popular ? <span className="popular-meta">Popular</span> : null}
                </div>
                <h3>{lang === "ar" ? item.nameAr : item.name}</h3>
                <p>{lang === "ar" ? item.descriptionAr : item.description}</p>
                {item.ingredients?.length ? (
                  <p className="food-ingredients">
                    {item.ingredients.slice(0, 4).join(" | ")}
                  </p>
                ) : null}
                {item.tags.length > 1 ? (
                  <div className="food-tags">
                    {item.tags.slice(1, 4).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                ) : null}
                {item.customizations?.length ? (
                  <small className="customization-note">Customizable</small>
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

      <button className="lily-button" onClick={() => setChatOpen(!chatOpen)}>
        <span>
          <Icon name="sparkle" size={23} />
        </span>
        <b>{lang === "ar" ? "اسأل ليلي" : "Ask Lily"}</b>
        <small>{lang === "ar" ? "مساعدتك الذكية" : "Your dining assistant"}</small>
      </button>

      {selected && (
        <div className="modal-layer" onMouseDown={() => setSelected(null)}>
          <div className="item-modal" onMouseDown={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelected(null)}>
              <Icon name="close" />
            </button>
            <img src={selected.image} alt={selected.name} />
            <div className="item-modal-content">
              <p className="eyebrow">CELIA SIGNATURE</p>
              <h2>{lang === "ar" ? selected.nameAr : selected.name}</h2>
              <p>{lang === "ar" ? selected.descriptionAr : selected.description}</p>
              <div className="item-options-scroll">
              <div className="item-metadata">
                <span><b>Category</b>{categoryLabel(selected.category, lang)}</span>
                {selected.calories ? <span><b>Calories</b>{selected.calories} kcal</span> : null}
                {selected.popular ? <span><b>Popularity</b>Popular choice</span> : null}
              </div>
              {selected.ingredients?.length ? (
                <div className="item-detail-section">
                  <b>Ingredients</b>
                  <p>{selected.ingredients.join(" | ")}</p>
                </div>
              ) : null}
              {selected.tags?.length ? (
                <div className="item-detail-section">
                  <b>Tags</b>
                  <div className="food-tags">
                    {selected.tags.map((tag) => <span key={tag}>{tag}</span>)}
                  </div>
                </div>
              ) : null}
              {selected.customizations?.length ? (
                selected.customizations.map((group) => {
                  const singleSelect = group.maxSelections === 1;
                  const selectedOptions = customizationSelections[group.id] ?? [];
                  return (
                    <div className="custom-row" key={group.id}>
                      <span>
                        <b>{group.name}</b>
                        <small>
                          {group.required
                            ? "Required"
                            : group.maxSelections
                              ? `Choose up to ${group.maxSelections}`
                              : "Optional"}
                        </small>
                      </span>
                      <div className="customization-options">
                        {group.options.map((option) => {
                          const active = selectedOptions.includes(option.id);
                          return (
                            <button
                              type="button"
                              className={active ? "active" : ""}
                              key={option.id}
                              onClick={() => toggleCustomization(group.id, option.id, singleSelect)}
                            >
                              {option.name}
                              {option.priceDelta ? ` + $ ${roundedPrice(option.priceDelta)}` : ""}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="no-customizations">No customizations available for this item.</p>
              )}
              </div>
              <label className="notes">
                <span>{lang === "ar" ? "تعليمات خاصة" : "Special instructions"}</span>
                <textarea
                  placeholder={
                    lang === "ar" ? "أي حساسية أو طلبات؟" : "Allergies or special requests?"
                  }
                />
              </label>
              <div className="item-order-actions">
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
                  className="primary-btn"
                  onClick={() => {
                    if (editingLineId) {
                      updateCartLine(editingLineId, customizationSelections);
                    } else {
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
                    : lang === "ar" ? "أضف إلى الطلب" : "Add to order"} <span>$ {roundedPrice(selected.price)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {cartOpen && (
        <div className="drawer-layer" onMouseDown={() => setCartOpen(false)}>
          <aside className="cart-drawer" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">TABLE {table}</p>
                <h2>{confirmed ? "Order sent" : "Your order"}</h2>
              </div>
              <button onClick={() => setCartOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            {confirmed ? (
              <div className="confirmation">
                <span>?</span>
                <h3>Thank you, Sarah</h3>
                  <p>Your order has been sent and is waiting for acceptance.</p>
                <div className="status-line">
                  <i></i>
                  <span>
                    <b>Confirmed</b>
                    <small>Estimated arrival in 20–25 min</small>
                  </span>
                </div>
                <button
                  className="primary-btn"
                   onClick={() => {
                    setConfirmed(false);
                    setCart([]);
                    setCartOpen(false);
                    setOrdersOpen(true);
                  }}
                >
                  Track my order
                </button>
              </div>
            ) : (
              <>
                <div className="cart-items">
                  {cart.map((line) => {
                    const item = menuItems.find((x) => x.id === line.itemId)!;
                    return (
                      <div className="cart-item" key={line.id}>
                        <img src={item.image} />
                        <div>
                          <h4>{item.name}</h4>
                          <small>Medium spice</small>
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
                  <span>Instructions for the kitchen</span>
                  <textarea placeholder="Add a note..." />
                </label>
                <div className="bill">
                  <p>
                    <span>Subtotal</span>
                    <b>$ {roundedPrice(total)}</b>
                  </p>
                  <p className="bill-total">
                    <span>Total</span>
                  <b>$ {roundedPrice(total)}</b>
                  </p>
                </div>
                <button
                  className="primary-btn"
                  disabled={!count}
                   onClick={() => void placeOrder()}
                >
                  Place order <Icon name="arrow" size={18} />
                </button>
              </>
            )}
          </aside>
        </div>
      )}

      {chatOpen && (
        <aside className="chat-popup">
          <div className="chat-head">
            <div className="lily-avatar">
              <Icon name="sparkle" />
            </div>
            <span>
              <b>Lily</b>
              <small>
                <i></i>
                {lang === "ar" ? "متصلة الآن" : "Online now"}
              </small>
            </span>
            <button onClick={() => setChatOpen(false)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="chat-body">
            <div className="chat-time">{lang === "ar" ? "اليوم، الآن" : "TODAY, NOW"}</div>
            {chatMessages.map((m, i) => (
              <div key={i}>
                <div className={`bubble ${m.from} markdown-answer`}>
                  <MarkdownMessage source={m.text} />
                </div>
              </div>
            ))}
            {typing && (
              <div className="typing">
                <i></i>
                <i></i>
                <i></i>
              </div>
            )}
            {chatMessages.length === 1 && (
              <div className="suggestions">
                {["Do you have burgers?", "Something with no cheese", "What drinks do you have?"].map((s) => (
                  <button key={s} onClick={() => askLily(s)}>
                    {s}
                  </button>
                ))}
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
              name="message"
              placeholder={lang === "ar" ? "اسأل ليلي..." : "Ask Lily anything..."}
            />
            <button>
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
                <p className="eyebrow">SARAH'S ORDERS</p>
                <h2>My orders</h2>
              </div>
              <button onClick={() => setOrdersOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="order-tabs">
              <button className={ordersTab === "current" ? "active" : ""} onClick={() => setOrdersTab("current")}>Current</button>
              <button className={ordersTab === "previous" ? "active" : ""} onClick={() => setOrdersTab("previous")}>Previous</button>
            </div>
            {ordersLoading && (
              <div className="loading-card-grid order-loading-grid" aria-label="Loading orders">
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
                  const lines = order.order_items.map((orderItem) => {
                    const item = menuItems.find((entry) => entry.name === orderItem.name);
                    return item ? { id: customizationKey(item.id, {}), itemId: item.id, quantity: orderItem.quantity, customizations: {} } : null;
                  }).filter((line): line is CartLine => Boolean(line));
                  setCart(lines); setEditingOrderId(order.id); setOrdersOpen(false); setCartOpen(true);
                }}
                onCancel={() => void cancelCustomerOrder(order)}
              />
            ))}
            {false && ordersTab === "current" && activeCurrentOrder && <div className="current-order">
              <div className="order-top">
                <span>
                  <small>ORDER</small>
                  <b>#{activeCurrentOrder.id.slice(0, 8).toUpperCase()}</b>
                </span>
                <span className={`status ${activeCurrentOrder.status}`}>{activeCurrentOrder.status[0].toUpperCase() + activeCurrentOrder.status.slice(1)}</span>
              </div>
              {activeCurrentOrder.status !== "cancelled" && <div className="order-progress">
                {["sent", "confirmed", "preparing", "ready", "completed"].map((step, index) => {
                  const currentStep = ["sent", "confirmed", "preparing", "ready", "completed"].indexOf(activeCurrentOrder.status);
                  return <i key={step} className={index < currentStep ? "done" : index === currentStep ? "active" : ""}></i>;
                })}
              </div>}
              {activeCurrentOrder.status !== "cancelled" && <div className="progress-labels">
                <span>Sent</span>
                <span>Confirmed</span>
                <span>Preparing</span>
                <span>Ready</span>
                <span>Completed</span>
              </div>}
              <div className="order-summary">
                <span>{activeCurrentOrder.order_items.map((item) => <span key={item.id ?? item.name}>{item.name} × {item.quantity}<br /></span>)}</span>
                <b>$ 220</b>
              </div>
              <div className="order-actions">
                <button disabled={activeCurrentOrder.status !== "sent"} onClick={() => {
                  const order = activeCurrentOrder;
                  if (!order) return;
                  const lines = order.order_items.map((orderItem) => {
                    const item = menuItems.find((entry) => entry.name === orderItem.name);
                    return item ? { id: customizationKey(item.id, {}), itemId: item.id, quantity: orderItem.quantity, customizations: {} } : null;
                  }).filter((line): line is CartLine => Boolean(line));
                  setCart(lines); setEditingOrderId(order.id); setOrdersOpen(false); setCartOpen(true);
                }}>Modify order</button>
                <button className="danger" disabled={activeCurrentOrder.status !== "sent"} onClick={() => {
                  const order = activeCurrentOrder;
                  if (order) void cancelCustomerOrder(order);
                }}>Cancel order</button>
              </div>
            </div>}
            {ordersTab === "previous" && <h3 className="history-title">Previous orders</h3>}
            {false && ordersTab === "current" && currentOrders.filter((o) => o.id !== activeCurrentOrder?.id).map((o) => (
              <button className="history-row current-order-summary" key={o.id} onClick={() => setExpandedOrderId(o.id)}>
                <span><b>#{o.id.slice(0, 8).toUpperCase()}</b><small>{o.order_items.length} items · {new Date(o.submitted_at).toLocaleString()}</small></span>
                <strong>{o.status[0].toUpperCase() + o.status.slice(1)}</strong>
              </button>
            ))}
            {ordersTab === "previous" && previousOrders.map((o) => (
              <div className="history-row" key={o.id}>
                <span>
                  <b>{o.id}</b>
                  <small>{new Date(o.submitted_at).toLocaleDateString()} · {o.order_items.length} items</small>
                </span>
                <strong>{o.status}</strong>
                <button
                  onClick={() => {
                    const item = menuItems.find((entry) => entry.id === 3);
                    if (item) addToCart(3, defaultCustomizationSelections(item), 1);
                    setOrdersOpen(false);
                    setCartOpen(true);
                  }}
                >
                  Reorder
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
            <p className="eyebrow">WELCOME TO CELIA</p>
            {authMode === "choice" && hasIdentity && <>
              <p className="eyebrow">YOUR CELIA ACCOUNT</p>
              <h2>{profile ? "Your account" : "Your guest visit"}</h2>
              <div className="account-summary">
                <div className="account-summary-avatar">{accountInitials}</div>
                <strong>{displayName}</strong>
                <span>{profile ? maskPhone(profile.phone) : "Guest account · this visit only"}</span>
              </div>
              <p>{profile ? "Your orders, favorites, and dining preferences are connected to this account." : "Your name is only used during this visit. Only your orders are saved."}</p>
              <button className="primary-btn" onClick={() => { setOrdersOpen(true); setLoginOpen(false); }}>View my orders</button>
              <button className="text-btn" onClick={signOut}>{profile ? "Sign out" : "Start over"}</button>
            </>}
            {authMode === "choice" && !hasIdentity && <>
              <h2>How would you like to continue?</h2>
              <p>Sign in to keep your orders and preferences together, or continue as a guest.</p>
              <div className="auth-choice-grid">
                <button className="primary-btn" onClick={() => setAuthMode("signin")}>Sign in</button>
                <button className="secondary-btn" onClick={() => setAuthMode("signup")}>Sign up</button>
                <button className="text-btn" onClick={() => setAuthMode("guest")}>Continue as a guest</button>
              </div>
            </>}
            {authMode === "guest" && <>
              <h2>Welcome, guest</h2>
              <p>What should we call you? We only use this for this visit.</p>
              <input className="auth-input" autoFocus placeholder="Your name" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
              <button className="primary-btn" disabled={!guestName.trim()} onClick={() => finishAuth(null)}>Continue <Icon name="arrow" size={18} /></button>
              <button className="text-btn" onClick={() => setAuthMode("choice")}>Back</button>
            </>}
            {(authMode === "signin" || authMode === "signup") && <>
              <h2>{authMode === "signup" ? "Create your account" : "Welcome back"}</h2>
              <p>{authMode === "signup" ? "Save your orders, preferences, and allergies for next time." : "Use your phone number and birth date to continue."}</p>
              {authMode === "signup" && <input className="auth-input" placeholder="Your name" value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} />}
              <input className="auth-input" type="tel" placeholder="Phone number" value={authForm.phone} onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })} />
              <input className="auth-input" type="date" aria-label="Birth date" value={authForm.birth_date} onChange={(e) => setAuthForm({ ...authForm, birth_date: e.target.value })} />
              {authError && <p className="auth-error">{authError}</p>}
              <button className="primary-btn" disabled={authLoading || !authForm.phone || !authForm.birth_date || (authMode === "signup" && !authForm.name.trim())} onClick={() => void submitAuth()}>{authLoading ? "Please wait…" : "Continue"} <Icon name="arrow" size={18} /></button>
              <button className="text-btn" onClick={() => { setAuthMode("choice"); setAuthError(""); }}>Back</button>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}








