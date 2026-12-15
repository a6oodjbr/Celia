import { useEffect, useMemo, useState } from "react";
import { customers, menuItems as fallbackMenuItems, orders, type MenuItem } from "./data/mockData";
import { askLily as askLilyApi, getMenu } from "./services/api";

type IconName =
  | "home"
  | "orders"
  | "menu"
  | "qr"
  | "users"
  | "settings"
  | "search"
  | "bell"
  | "sun"
  | "moon"
  | "globe"
  | "bag"
  | "heart"
  | "plus"
  | "minus"
  | "arrow"
  | "sparkle"
  | "send"
  | "close"
  | "chevron"
  | "clock"
  | "star"
  | "more"
  | "edit"
  | "trash"
  | "download"
  | "trend"
  | "logout"
  | "phone";

const paths: Record<IconName, React.ReactNode> = {
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h14V10" />
      <path d="M9 20v-6h6v6" />
    </>
  ),
  orders: (
    <>
      <path d="M6 3h12v18H6z" />
      <path d="M9 7h6M9 11h6M9 15h4" />
    </>
  ),
  menu: (
    <>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </>
  ),
  qr: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.09A1.7 1.7 0 0 0 9 19.36a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15 1.7 1.7 0 0 0 3.09 14H3v-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6h.02A1.7 1.7 0 0 0 10 3.09V3h4v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9v.02A1.7 1.7 0 0 0 20.91 10H21v4h-.09A1.7 1.7 0 0 0 19.4 15Z" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
    </>
  ),
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
    </>
  ),
  bag: (
    <>
      <path d="M5 8h14l1 13H4L5 8Z" />
      <path d="M9 9V6a3 3 0 0 1 6 0v3" />
    </>
  ),
  heart: (
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  arrow: <path d="m9 18 6-6-6-6" />,
  sparkle: (
    <>
      <path d="m12 3 1.3 3.7L17 8l-3.7 1.3L12 13l-1.3-3.7L7 8l3.7-1.3L12 3Z" />
      <path d="m19 14 .7 2.3L22 17l-2.3.7L19 20l-.7-2.3L16 17l2.3-.7L19 14ZM5 14l.5 1.5L7 16l-1.5.5L5 18l-.5-1.5L3 16l1.5-.5L5 14Z" />
    </>
  ),
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4 20-7Z" />
      <path d="M22 2 11 13" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
    </>
  ),
  trend: (
    <>
      <path d="m3 17 6-6 4 4 8-9" />
      <path d="M15 6h6v6" />
    </>
  ),
  logout: (
    <>
      <path d="M10 17l5-5-5-5M15 12H3M21 19V5a2 2 0 0 0-2-2h-6" />
    </>
  ),
  phone: (
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2.1Z" />
  ),
};

function Icon({
  name,
  size = 20,
  className = "",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <span className="brand-mark">
        <span>C</span>
        <i>✦</i>
      </span>
      {!compact && (
        <span className="brand-name">
          Celia<small>A smarter dining experience</small>
        </span>
      )}
    </div>
  );
}

type Lang = "en" | "ar";

function UtilityButtons({
  lang,
  setLang,
  dark,
  setDark,
}: {
  lang: Lang;
  setLang: (l: Lang) => void;
  dark: boolean;
  setDark: (v: boolean) => void;
}) {
  return (
    <div className="utility-buttons">
      <button className="icon-btn" onClick={() => setDark(!dark)} aria-label="Toggle color mode">
        <Icon name={dark ? "sun" : "moon"} size={18} />
      </button>
      <button className="lang-btn" onClick={() => setLang(lang === "en" ? "ar" : "en")}>
        <Icon name="globe" size={17} />
        {lang === "en" ? "ع" : "EN"}
      </button>
    </div>
  );
}

function CustomerApp({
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
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MenuItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [cart, setCart] = useState<Record<number, number>>({ 1: 1 });
  const [chatMessages, setChatMessages] = useState([
    {
      from: "lily",
      text:
        lang === "ar"
          ? "مرحباً، أنا ليلي. ماذا ترغب أن تتناول اليوم؟"
          : "Hi, I’m Lily. What are you in the mood for today?",
    },
  ]);
  const [typing, setTyping] = useState(false);
  const categories = ["All", "Starters", "Mains", "Desserts", "Drinks"];
  const filtered = useMemo(
    () =>
      menuItems.filter(
        (item) =>
          (category === "All" || item.category === category) &&
          `${item.name} ${item.nameAr}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [category, query],
  );
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const total = Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + (menuItems.find((x) => x.id === Number(id))?.price || 0) * qty,
    0,
  );
  const add = (id: number) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  const remove = (id: number) =>
    setCart((c) => {
      const next = { ...c, [id]: Math.max(0, (c[id] || 0) - 1) };
      if (!next[id]) delete next[id];
      return next;
    });
  const askLily = (text: string) => {
    setChatMessages((m) => [...m, { from: "user", text }]);
    setTyping(true);
    void askLilyApi({
      user_id: `customer-table-${table}`,
      message: text,
      session_id: `table-${table}`,
    })
      .then((response) => {
        setChatMessages((m) => [...m, { from: "lily", text: response.answer }]);
      })
      .catch(() => {
        setChatMessages((m) => [
          ...m,
          { from: "lily", text: "I’m having trouble connecting right now. Please try again." },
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
              : "I’d recommend the Rose Harissa Salmon. It’s bright, gently spiced, and one of Celia’s most-loved dishes.",
        },
      ]);
    }, 850);
  };
  return (
    <div className="customer-shell">
      <header className="customer-header">
        <Logo />
        <nav className="customer-nav">
          <button className="nav-link active">{lang === "ar" ? "القائمة" : "Menu"}</button>
          <button className="nav-link" onClick={() => setOrdersOpen(true)}>
            {lang === "ar" ? "طلباتي" : "My orders"}
          </button>
        </nav>
        <div className="header-actions">
          <span className="table-pill">
            <i></i>
            {lang === "ar" ? "طاولة" : "Table"} {table}
          </span>
          <UtilityButtons {...{ lang, setLang, dark, setDark }} />
          <button className="account-dot" onClick={() => setLoginOpen(true)}>
            SM
          </button>
          <button className="bag-btn" onClick={() => setCartOpen(true)}>
            <Icon name="bag" />
            <b>{count}</b>
          </button>
        </div>
      </header>

      <main className="customer-main">
        <section className="welcome">
          <div>
            <p className="eyebrow">
              {lang === "ar" ? `مساء الخير • طاولة ${table}` : `GOOD EVENING • TABLE ${table}`}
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
          <button className="filter-button">
            <span>≡</span>
            {lang === "ar" ? "تصفية" : "Filters"}
          </button>
        </section>

        <div className="category-tabs">
          {categories.map((c) => (
            <button
              key={c}
              className={category === c ? "active" : ""}
              onClick={() => setCategory(c)}
            >
              {lang === "ar"
                ? (
                    {
                      All: "الكل",
                      Starters: "المقبلات",
                      Mains: "الأطباق الرئيسية",
                      Desserts: "الحلويات",
                      Drinks: "المشروبات",
                    } as Record<string, string>
                  )[c]
                : c}
            </button>
          ))}
        </div>

        <section className="section-heading">
          <div>
            <p className="eyebrow">{lang === "ar" ? "مختارة لك" : "CURATED FOR YOU"}</p>
            <h2>{lang === "ar" ? "أطباق مميزة" : "Celia signatures"}</h2>
          </div>
          <span>
            {filtered.length} {lang === "ar" ? "أطباق" : "dishes"}
          </span>
        </section>

        <div className="menu-grid">
          {filtered.map((item, index) => (
            <article
              className={`food-card ${index === 0 ? "featured" : ""} ${!item.available ? "unavailable" : ""}`}
              key={item.id}
            >
              <button className="heart-btn">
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
                    <Icon name="star" size={14} />
                    {item.rating}
                  </span>
                  <span>
                    <Icon name="clock" size={14} />
                    {item.time}
                  </span>
                </div>
                <h3>{lang === "ar" ? item.nameAr : item.name}</h3>
                <p>{lang === "ar" ? item.descriptionAr : item.description}</p>
                <div className="food-bottom">
                  <strong>AED {item.price}</strong>
                  <button
                    disabled={!item.available}
                    onClick={() => {
                      add(item.id);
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
              <div className="custom-row">
                <span>
                  <b>{lang === "ar" ? "درجة التوابل" : "Spice level"}</b>
                  <small>{lang === "ar" ? "اختر ما يناسبك" : "Choose your preference"}</small>
                </span>
                <div>
                  <button>Mild</button>
                  <button className="active">Medium</button>
                  <button>Hot</button>
                </div>
              </div>
              <label className="notes">
                <span>{lang === "ar" ? "تعليمات خاصة" : "Special instructions"}</span>
                <textarea
                  placeholder={
                    lang === "ar" ? "أي حساسية أو طلبات؟" : "Allergies or special requests?"
                  }
                />
              </label>
              <button
                className="primary-btn"
                onClick={() => {
                  add(selected.id);
                  setSelected(null);
                  setCartOpen(true);
                }}
              >
                {lang === "ar" ? "أضف إلى الطلب" : "Add to order"} <span>AED {selected.price}</span>
              </button>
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
                <h2>{confirmed ? "Order confirmed" : "Your order"}</h2>
              </div>
              <button onClick={() => setCartOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            {confirmed ? (
              <div className="confirmation">
                <span>✓</span>
                <h3>Thank you, Sarah</h3>
                <p>Order #CL-1049 is confirmed. We’ve sent it to the kitchen.</p>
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
                    setCart({});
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
                  {Object.entries(cart).map(([id, qty]) => {
                    const item = menuItems.find((x) => x.id === Number(id))!;
                    return (
                      <div className="cart-item" key={id}>
                        <img src={item.image} />
                        <div>
                          <h4>{item.name}</h4>
                          <small>Medium spice</small>
                          <strong>AED {item.price}</strong>
                        </div>
                        <div className="qty">
                          <button onClick={() => remove(item.id)}>
                            <Icon name="minus" size={14} />
                          </button>
                          <b>{qty}</b>
                          <button onClick={() => add(item.id)}>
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
                    <b>AED {total}</b>
                  </p>
                  <p>
                    <span>VAT (5%)</span>
                    <b>AED {(total * 0.05).toFixed(2)}</b>
                  </p>
                  <p className="bill-total">
                    <span>Total</span>
                    <b>AED {(total * 1.05).toFixed(2)}</b>
                  </p>
                </div>
                <button
                  className="primary-btn"
                  disabled={!count}
                  onClick={() => setConfirmed(true)}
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
              <div key={i} className={`bubble ${m.from}`}>
                {m.text}
              </div>
            ))}
            {chatMessages.length > 1 && (
              <div className="recommend-card">
                <img src={menuItems[0].image} />
                <div>
                  <b>{lang === "ar" ? menuItems[0].nameAr : menuItems[0].name}</b>
                  <small>AED 94</small>
                </div>
                <button onClick={() => add(1)}>
                  <Icon name="plus" size={16} />
                </button>
              </div>
            )}
            {typing && (
              <div className="typing">
                <i></i>
                <i></i>
                <i></i>
              </div>
            )}
            <div className="suggestions">
              {["What’s your signature dish?", "Something light", "No dairy"].map((s) => (
                <button key={s} onClick={() => askLily(s)}>
                  {s}
                </button>
              ))}
            </div>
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
              <button className="active">Current</button>
              <button>Previous</button>
            </div>
            <div className="current-order">
              <div className="order-top">
                <span>
                  <small>ORDER</small>
                  <b>#CL-1049</b>
                </span>
                <span className="status preparing">Preparing</span>
              </div>
              <div className="order-progress">
                <i className="done"></i>
                <i className="done"></i>
                <i className="active"></i>
                <i></i>
              </div>
              <div className="progress-labels">
                <span>Confirmed</span>
                <span>Preparing</span>
                <span>Ready</span>
              </div>
              <div className="order-summary">
                <span>
                  Rose Harissa Salmon × 2<br />
                  Celia Citrus Fizz × 1
                </span>
                <b>AED 220</b>
              </div>
              <div className="order-actions">
                <button>Modify order</button>
                <button className="danger">Cancel order</button>
              </div>
            </div>
            <h3 className="history-title">Previous orders</h3>
            {[
              { id: "#CL-1039", date: "22 May", total: 178 },
              { id: "#CL-1021", date: "14 May", total: 126 },
            ].map((o) => (
              <div className="history-row" key={o.id}>
                <span>
                  <b>{o.id}</b>
                  <small>{o.date} · 3 items</small>
                </span>
                <strong>AED {o.total}</strong>
                <button
                  onClick={() => {
                    add(3);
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
        <div className="modal-layer" onMouseDown={() => setLoginOpen(false)}>
          <div className="login-modal" onMouseDown={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setLoginOpen(false)}>
              <Icon name="close" />
            </button>
            <Logo />
            <p className="eyebrow">WELCOME TO CELIA</p>
            <h2>Your table is waiting</h2>
            <p>Enter your phone number to view orders and save your favorites.</p>
            <label className="phone-input">
              <span>+971</span>
              <input placeholder="50 000 0000" />
            </label>
            <button className="primary-btn" onClick={() => setLoginOpen(false)}>
              Continue <Icon name="arrow" size={18} />
            </button>
            <small>UI demo only — no account will be created.</small>
          </div>
        </div>
      )}
    </div>
  );
}

const adminNav = [
  ["home", "Overview"],
  ["orders", "Orders"],
  ["menu", "Menu"],
  ["qr", "QR & tables"],
  ["users", "Customers"],
] as [IconName, string][];

function AdminApp({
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
  const [page, setPage] = useState("Overview");
  const [orderList, setOrderList] = useState(orders);
  const [selectedOrder, setSelectedOrder] = useState<(typeof orders)[0] | null>(null);
  const [menuList, setMenuList] = useState(menuItems);
  const [itemEditor, setItemEditor] = useState<MenuItem | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => setMenuList(menuItems), [menuItems]);
  const updateStatus = (id: string, status: string) => {
    setOrderList((list) => list.map((o) => (o.id === id ? { ...o, status } : o)));
    setSelectedOrder((o) => (o?.id === id ? { ...o, status } : o));
    setNotice(`${id} updated to ${status}`);
    setTimeout(() => setNotice(""), 2200);
  };
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Logo />
        <div className="venue-switcher">
          <span>C</span>
          <div>
            <b>Celia Downtown</b>
            <small>Flagship restaurant</small>
          </div>
          <Icon name="chevron" size={15} />
        </div>
        <nav>
          {adminNav.map(([icon, label]) => (
            <button
              key={label}
              className={page === label ? "active" : ""}
              onClick={() => setPage(label)}
            >
              <Icon name={icon} />
              <span>{label}</span>
              {label === "Orders" && <b>6</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button>
            <Icon name="settings" />
            <span>Settings</span>
          </button>
          <div className="admin-user">
            <span>LA</span>
            <div>
              <b>Layla Ahmed</b>
              <small>Administrator</small>
            </div>
            <Icon name="more" size={17} />
          </div>
        </div>
      </aside>
      <main className="admin-main">
        <header className="admin-header">
          <div>
            <p className="eyebrow">CELIA RESTAURANT</p>
            <h1>{page}</h1>
          </div>
          <div className="admin-actions">
            <UtilityButtons {...{ lang, setLang, dark, setDark }} />
            <button className="icon-btn bell-admin">
              <Icon name="bell" size={19} />
              <i></i>
            </button>
            <button
              className="open-customer"
              onClick={() => {
                window.history.pushState({}, "", "/?table=5");
                window.location.reload();
              }}
            >
              Customer view <Icon name="arrow" size={16} />
            </button>
          </div>
        </header>
        {notice && (
          <div className="admin-notice">
            <span>✓</span>
            {notice}
          </div>
        )}
        {page === "Overview" && <Dashboard setPage={setPage} menuItems={menuItems} />}
        {page === "Orders" && <OrdersPage orders={orderList} onSelect={setSelectedOrder} />}
        {page === "Menu" && (
          <MenuPage items={menuList} setItems={setMenuList} onEdit={setItemEditor} />
        )}
        {page === "QR & tables" && <QrPage />}
        {page === "Customers" && <CustomersPage />}
      </main>
      {selectedOrder && (
        <div className="drawer-layer admin-layer" onMouseDown={() => setSelectedOrder(null)}>
          <aside className="order-drawer" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">ORDER DETAILS</p>
                <h2>{selectedOrder.id}</h2>
              </div>
              <button onClick={() => setSelectedOrder(null)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="order-detail-meta">
              <span>
                <small>Table</small>
                <b>{selectedOrder.table}</b>
              </span>
              <span>
                <small>Placed</small>
                <b>{selectedOrder.time}</b>
              </span>
              <span>
                <small>Total</small>
                <b>AED {selectedOrder.total}</b>
              </span>
            </div>
            <div className="customer-mini">
              <span>
                {selectedOrder.customer
                  .split(" ")
                  .map((x) => x[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <div>
                <b>{selectedOrder.customer}</b>
                <small>{selectedOrder.phone}</small>
              </div>
              <button>
                <Icon name="phone" size={17} />
              </button>
            </div>
            <h3>Order items</h3>
            <div className="detail-items">
              <div>
                <img src={menuItems[0].image} />
                <span>
                  <b>Rose Harissa Salmon</b>
                  <small>Medium spice · No onions</small>
                </span>
                <strong>× 2</strong>
              </div>
              <div>
                <img src={menuItems[4].image} />
                <span>
                  <b>Celia Citrus Fizz</b>
                  <small>Less ice</small>
                </span>
                <strong>× 1</strong>
              </div>
            </div>
            <label className="notes">
              <span>Special instructions</span>
              <p>“Please serve the drinks first. One guest has a mild nut allergy.”</p>
            </label>
            <div className="status-editor">
              <span>Update status</span>
              <div>
                {["Confirmed", "Preparing", "Ready", "Completed"].map((s) => (
                  <button
                    className={selectedOrder.status === s ? "active" : ""}
                    onClick={() => updateStatus(selectedOrder.id, s)}
                    key={s}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="drawer-footer">
              <button>
                <Icon name="edit" size={17} />
                Edit order
              </button>
              <button className="danger">
                <Icon name="trash" size={17} />
                Cancel order
              </button>
            </div>
          </aside>
        </div>
      )}
      {itemEditor && (
        <div className="modal-layer" onMouseDown={() => setItemEditor(null)}>
          <div className="edit-item-modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">MENU ITEM</p>
                <h2>Edit dish</h2>
              </div>
              <button onClick={() => setItemEditor(null)}>
                <Icon name="close" />
              </button>
            </div>
            <img className="editor-image" src={itemEditor.image} />
            <div className="form-grid">
              <label>
                <span>English name</span>
                <input defaultValue={itemEditor.name} />
              </label>
              <label>
                <span>Arabic name</span>
                <input dir="rtl" defaultValue={itemEditor.nameAr} />
              </label>
              <label className="wide">
                <span>Description</span>
                <textarea defaultValue={itemEditor.description} />
              </label>
              <label>
                <span>Price (AED)</span>
                <input type="number" defaultValue={itemEditor.price} />
              </label>
              <label>
                <span>Category</span>
                <select defaultValue={itemEditor.category}>
                  <option>Mains</option>
                  <option>Starters</option>
                  <option>Desserts</option>
                </select>
              </label>
            </div>
            <button className="primary-btn" onClick={() => setItemEditor(null)}>
              Save changes
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Dashboard({
  setPage,
  menuItems,
}: {
  setPage: (p: string) => void;
  menuItems: MenuItem[];
}) {
  const cards = [
    ["Total orders", "148", "+12.5%", "orders"],
    ["Pending", "06", "Needs attention", "clock"],
    ["Preparing", "12", "In the kitchen", "sparkle"],
    ["Revenue", "AED 18,420", "+8.2%", "trend"],
  ] as [string, string, string, IconName][];
  return (
    <div className="dashboard-content">
      <div className="date-row">
        <span>Tuesday, 28 May</span>
        <div className="live-dot">
          <i></i>Live service
        </div>
      </div>
      <section className="metric-grid">
        {cards.map(([label, value, detail, icon], i) => (
          <article key={label}>
            <div className={`metric-icon c${i}`}>
              <Icon name={icon} />
            </div>
            <span>{label}</span>
            <strong>{value}</strong>
            <small className={i === 1 ? "attention" : ""}>{detail}</small>
          </article>
        ))}
      </section>
      <section className="dashboard-grid">
        <article className="panel revenue-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">PERFORMANCE</p>
              <h2>Revenue overview</h2>
            </div>
            <select>
              <option>Last 7 days</option>
            </select>
          </div>
          <div className="revenue-total">
            <strong>AED 84,280</strong>
            <span>
              <Icon name="trend" size={14} /> 12.8%
            </span>
            <small>vs previous period</small>
          </div>
          <div className="chart">
            <div className="y-labels">
              <span>20k</span>
              <span>15k</span>
              <span>10k</span>
              <span>5k</span>
              <span>0</span>
            </div>
            <svg viewBox="0 0 620 190" preserveAspectRatio="none">
              <defs>
                <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#c98291" stopOpacity=".3" />
                  <stop offset="1" stopColor="#c98291" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                className="area"
                d="M0 145 C50 140 75 90 120 105 S190 130 230 82 S300 52 345 78 S425 112 470 60 S550 32 620 42 L620 190 L0 190Z"
              />
              <path
                className="line"
                d="M0 145 C50 140 75 90 120 105 S190 130 230 82 S300 52 345 78 S425 112 470 60 S550 32 620 42"
              />
              <circle cx="470" cy="60" r="5" />
            </svg>
            <div className="x-labels">
              <span>Mon</span>
              <span>Tue</span>
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>
              <span>Sun</span>
            </div>
          </div>
        </article>
        <article className="panel status-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">TODAY</p>
              <h2>Order status</h2>
            </div>
            <button onClick={() => setPage("Orders")}>
              <Icon name="arrow" size={17} />
            </button>
          </div>
          <div className="donut-wrap">
            <div className="donut">
              <span>
                <strong>148</strong>
                <small>Total</small>
              </span>
            </div>
            <div className="donut-legend">
              <p>
                <i className="rose"></i>
                <span>Completed</span>
                <b>98</b>
              </p>
              <p>
                <i className="peach"></i>
                <span>Preparing</span>
                <b>24</b>
              </p>
              <p>
                <i className="gold"></i>
                <span>Pending</span>
                <b>18</b>
              </p>
              <p>
                <i className="gray"></i>
                <span>Cancelled</span>
                <b>8</b>
              </p>
            </div>
          </div>
        </article>
      </section>
      <section className="panel recent-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">LIVE ORDERS</p>
            <h2>Recent orders</h2>
          </div>
          <button className="text-button" onClick={() => setPage("Orders")}>
            View all <Icon name="arrow" size={15} />
          </button>
        </div>
        <OrderTable orders={orders.slice(0, 4)} onSelect={() => setPage("Orders")} />
      </section>
    </div>
  );
}

function Status({ value }: { value: string }) {
  return (
    <span className={`status ${value.toLowerCase()}`}>
      <i></i>
      {value}
    </span>
  );
}
function OrderTable({
  orders: list,
  onSelect,
}: {
  orders: typeof orders;
  onSelect: (o: (typeof orders)[0]) => void;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Table</th>
            <th>Customer</th>
            <th>Items</th>
            <th>Status</th>
            <th>Total</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((o) => (
            <tr key={o.id} onClick={() => onSelect(o)}>
              <td>
                <b>{o.id}</b>
                <small>{o.time}</small>
              </td>
              <td>
                <span className="table-no">{o.table}</span>
              </td>
              <td>{o.customer}</td>
              <td className="muted-cell">{o.items}</td>
              <td>
                <Status value={o.status} />
              </td>
              <td>
                <b>AED {o.total}</b>
              </td>
              <td>
                <button>
                  <Icon name="more" size={17} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function OrdersPage({
  orders: list,
  onSelect,
}: {
  orders: typeof orders;
  onSelect: (o: (typeof orders)[0]) => void;
}) {
  const [filter, setFilter] = useState("All");
  const filtered = filter === "All" ? list : list.filter((o) => o.status === filter);
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search order, customer or table..." />
        </label>
        <button className="filter-button">≡ Filters</button>
        <button className="primary-small">+ New order</button>
      </div>
      <div className="order-filter-tabs">
        {["All", "Pending", "Confirmed", "Preparing", "Ready", "Completed", "Cancelled"].map(
          (x) => (
            <button className={filter === x ? "active" : ""} onClick={() => setFilter(x)} key={x}>
              {x}
              {x === "All" && <span>{list.length}</span>}
            </button>
          ),
        )}
      </div>
      <section className="panel orders-panel">
        <OrderTable orders={filtered} onSelect={onSelect} />
      </section>
    </div>
  );
}
function MenuPage({
  items,
  setItems,
  onEdit,
}: {
  items: MenuItem[];
  setItems: React.Dispatch<React.SetStateAction<MenuItem[]>>;
  onEdit: (i: MenuItem) => void;
}) {
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search menu items..." />
        </label>
        <button className="filter-button">≡ Categories</button>
        <button className="primary-small" onClick={() => onEdit(items[0])}>
          + Add item
        </button>
      </div>
      <div className="menu-admin-grid">
        {items.map((item) => (
          <article key={item.id}>
            <img src={item.image} />
            <div className="admin-food-info">
              <span className="food-tag">{item.category}</span>
              <button className="more-btn">
                <Icon name="more" size={17} />
              </button>
              <h3>{item.name}</h3>
              <p>{item.nameAr}</p>
              <strong>AED {item.price}</strong>
              <div className="availability">
                <span
                  className={item.available ? "on" : ""}
                  onClick={() =>
                    setItems((all) =>
                      all.map((x) => (x.id === item.id ? { ...x, available: !x.available } : x)),
                    )
                  }
                >
                  <i></i>
                </span>
                <small>{item.available ? "Available" : "Unavailable"}</small>
                <button onClick={() => onEdit(item)}>
                  <Icon name="edit" size={15} /> Edit
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
function QrPage() {
  return (
    <div className="page-content">
      <div className="page-toolbar qr-toolbar">
        <div>
          <p>12 dining tables</p>
          <small>Each table has a unique ordering link</small>
        </div>
        <button className="primary-small">+ Add table</button>
      </div>
      <div className="qr-grid">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
          <article key={n} className={n === 5 ? "active" : ""}>
            <div className="qr-card-head">
              <span>Table</span>
              <b>{String(n).padStart(2, "0")}</b>
              <i>{n === 5 ? "Occupied" : "Available"}</i>
            </div>
            <div className="fake-qr">
              {Array.from({ length: 49 }).map((_, i) => (
                <span key={i} className={(i * n + i * 3) % 5 < 2 ? "fill" : ""}></span>
              ))}
            </div>
            <small>celia.ae/?table={n}</small>
            <div>
              <button>
                <Icon name="download" size={15} /> Download
              </button>
              <button>Print</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
function CustomersPage() {
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search by name or phone number..." />
        </label>
        <button className="filter-button">≡ Segments</button>
      </div>
      <section className="panel customer-list">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone number</th>
              <th>Orders</th>
              <th>Total spent</th>
              <th>Favorite</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.phone}>
                <td>
                  <span className="customer-cell">
                    <i>
                      {c.name
                        .split(" ")
                        .map((x) => x[0])
                        .slice(0, 2)
                        .join("")}
                    </i>
                    <b>{c.name}</b>
                  </span>
                </td>
                <td>{c.phone}</td>
                <td>{c.orders}</td>
                <td>
                  <b>AED {c.spent}</b>
                </td>
                <td>{c.favorite}</td>
                <td>
                  <button>
                    <Icon name="arrow" size={17} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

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
