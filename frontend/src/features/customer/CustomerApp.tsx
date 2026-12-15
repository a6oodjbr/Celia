import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { MenuItem } from "../../data/mockData";
import { askLily as askLilyApi } from "../../services/api";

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
          ? "Ù…Ø±Ø­Ø¨Ø§Ù‹ØŒ Ø£Ù†Ø§ Ù„ÙŠÙ„ÙŠ. Ù…Ø§Ø°Ø§ ØªØ±ØºØ¨ Ø£Ù† ØªØªÙ†Ø§ÙˆÙ„ Ø§Ù„ÙŠÙˆÙ…ØŸ"
          : "Hi, Iâ€™m Lily. What are you in the mood for today?",
    },
  ]);
  const [typing, setTyping] = useState(false);
  const categories = useMemo(() => {
    const uniqueCategories = Array.from(
      new Set(menuItems.map((item) => item.category.trim()).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b));
    return ["All", ...uniqueCategories];
  }, [menuItems]);
  const filtered = useMemo(
    () =>
      menuItems.filter(
        (item) =>
          (category === "All" || item.category === category) &&
          `${item.name} ${item.nameAr}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [category, query],
  );
  useEffect(() => {
    if (!categories.includes(category)) setCategory("All");
  }, [categories, category]);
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
          { from: "lily", text: "Iâ€™m having trouble connecting right now. Please try again." },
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
              ? "Ø£Ø±Ø´Ù‘Ø­ Ù„Ùƒ Ø³Ù„Ù…ÙˆÙ† Ù‡Ø±ÙŠØ³Ø© Ø§Ù„ÙˆØ±Ø¯. Ù†ÙƒÙ‡ØªÙ‡ Ù…ØªÙˆØ§Ø²Ù†Ø© ÙˆÙ‡Ùˆ Ù…Ù† Ø£Ø·Ø¨Ø§Ù‚ Ø³ÙŠÙ„ÙŠØ§ Ø§Ù„Ø£ÙƒØ«Ø± Ø·Ù„Ø¨Ø§Ù‹."
              : "Iâ€™d recommend the Rose Harissa Salmon. Itâ€™s bright, gently spiced, and one of Celiaâ€™s most-loved dishes.",
        },
      ]);
    }, 850);
  };
  return (
    <div className="customer-shell">
      <header className="customer-header">
        <Logo />
        <nav className="customer-nav">
          <button className="nav-link active">{lang === "ar" ? "Ø§Ù„Ù‚Ø§Ø¦Ù…Ø©" : "Menu"}</button>
          <button className="nav-link" onClick={() => setOrdersOpen(true)}>
            {lang === "ar" ? "Ø·Ù„Ø¨Ø§ØªÙŠ" : "My orders"}
          </button>
        </nav>
        <div className="header-actions">
          <span className="table-pill">
            <i></i>
            {lang === "ar" ? "Ø·Ø§ÙˆÙ„Ø©" : "Table"} {table}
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
              {lang === "ar" ? `Ù…Ø³Ø§Ø¡ Ø§Ù„Ø®ÙŠØ± â€¢ Ø·Ø§ÙˆÙ„Ø© ${table}` : `GOOD EVENING â€¢ TABLE ${table}`}
            </p>
            <h1>
              {lang === "ar" ? (
                <>
                  Ù…Ø§Ø°Ø§ ØªØ±ØºØ¨ ÙÙŠ
                  <br />
                  <em>ØªØ°ÙˆÙ‘Ù‚Ù‡ Ø§Ù„ÙŠÙˆÙ…ØŸ</em>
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
                ? "Ù†ÙƒÙ‡Ø§Øª Ù…ÙˆØ³Ù…ÙŠØ©ØŒ Ù…ÙƒÙˆÙ†Ø§Øª Ù…Ø¯Ø±ÙˆØ³Ø©ØŒ ÙˆÙ„Ø­Ø¸Ø§Øª Ù…ØµÙ†ÙˆØ¹Ø© Ø¨Ø°ÙƒØ§Ø¡."
                : "Seasonal flavors, thoughtful ingredients, and moments made a little smarter."}
            </p>
          </div>
          <div className="ready-toast">
            <span className="ready-icon">
              <Icon name="bell" size={18} />
            </span>
            <span>
              <b>{lang === "ar" ? "Ø·Ù„Ø¨Ùƒ Ø§Ù„Ø³Ø§Ø¨Ù‚ Ø¬Ø§Ù‡Ø²" : "Your last order is ready"}</b>
              <small>
                {lang === "ar" ? "Ø±Ù‚Ù… CL-1039 â€¢ Ø§Ø³ØªÙ…ØªØ¹ Ø¨ÙˆØ¬Ø¨ØªÙƒ" : "#CL-1039 Â· Enjoy your meal"}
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
                lang === "ar" ? "Ø§Ø¨Ø­Ø« Ø¹Ù† Ø·Ø¨Ù‚ Ø£Ùˆ Ù…ÙƒÙˆÙ‘Ù†..." : "Search dishes, ingredients..."
              }
            />
            <kbd>âŒ˜ K</kbd>
          </label>
          <button className="filter-button">
            <span>â‰¡</span>
            {lang === "ar" ? "ØªØµÙÙŠØ©" : "Filters"}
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
                      All: "Ø§Ù„ÙƒÙ„",
                      Starters: "Ø§Ù„Ù…Ù‚Ø¨Ù„Ø§Øª",
                      Mains: "Ø§Ù„Ø£Ø·Ø¨Ø§Ù‚ Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠØ©",
                      Desserts: "Ø§Ù„Ø­Ù„ÙˆÙŠØ§Øª",
                      Drinks: "Ø§Ù„Ù…Ø´Ø±ÙˆØ¨Ø§Øª",
                    } as Record<string, string>
                  )[c]
                : c}
            </button>
          ))}
        </div>

        <section className="section-heading">
          <div>
            <p className="eyebrow">{lang === "ar" ? "Ù…Ø®ØªØ§Ø±Ø© Ù„Ùƒ" : "CURATED FOR YOU"}</p>
            <h2>{lang === "ar" ? "Ø£Ø·Ø¨Ø§Ù‚ Ù…Ù…ÙŠØ²Ø©" : "Celia signatures"}</h2>
          </div>
          <span>
            {filtered.length} {lang === "ar" ? "Ø£Ø·Ø¨Ø§Ù‚" : "dishes"}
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
                  <span className="sold-out">{lang === "ar" ? "Ù†ÙØ¯Øª Ø§Ù„ÙƒÙ…ÙŠØ©" : "Sold out"}</span>
                )}
              </div>
              <div className="food-info">
                <div className="food-meta">
                  <span>
                    {item.category}
                  </span>
                  {item.calories ? <span>{item.calories} kcal</span> : null}
                  {item.popular ? <span className="popular-meta">Popular</span> : null}
                </div>
                <h3>{lang === "ar" ? item.nameAr : item.name}</h3>
                <p>{lang === "ar" ? item.descriptionAr : item.description}</p>
                {item.ingredients?.length ? (
                  <p className="food-ingredients">
                    {item.ingredients.slice(0, 4).join(" Â· ")}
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
        <b>{lang === "ar" ? "Ø§Ø³Ø£Ù„ Ù„ÙŠÙ„ÙŠ" : "Ask Lily"}</b>
        <small>{lang === "ar" ? "Ù…Ø³Ø§Ø¹Ø¯ØªÙƒ Ø§Ù„Ø°ÙƒÙŠØ©" : "Your dining assistant"}</small>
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
                  <b>{lang === "ar" ? "Ø¯Ø±Ø¬Ø© Ø§Ù„ØªÙˆØ§Ø¨Ù„" : "Spice level"}</b>
                  <small>{lang === "ar" ? "Ø§Ø®ØªØ± Ù…Ø§ ÙŠÙ†Ø§Ø³Ø¨Ùƒ" : "Choose your preference"}</small>
                </span>
                <div>
                  <button>Mild</button>
                  <button className="active">Medium</button>
                  <button>Hot</button>
                </div>
              </div>
              <label className="notes">
                <span>{lang === "ar" ? "ØªØ¹Ù„ÙŠÙ…Ø§Øª Ø®Ø§ØµØ©" : "Special instructions"}</span>
                <textarea
                  placeholder={
                    lang === "ar" ? "Ø£ÙŠ Ø­Ø³Ø§Ø³ÙŠØ© Ø£Ùˆ Ø·Ù„Ø¨Ø§ØªØŸ" : "Allergies or special requests?"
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
                {lang === "ar" ? "Ø£Ø¶Ù Ø¥Ù„Ù‰ Ø§Ù„Ø·Ù„Ø¨" : "Add to order"} <span>AED {selected.price}</span>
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
                <span>âœ“</span>
                <h3>Thank you, Sarah</h3>
                <p>Order #CL-1049 is confirmed. Weâ€™ve sent it to the kitchen.</p>
                <div className="status-line">
                  <i></i>
                  <span>
                    <b>Confirmed</b>
                    <small>Estimated arrival in 20â€“25 min</small>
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
                {lang === "ar" ? "Ù…ØªØµÙ„Ø© Ø§Ù„Ø¢Ù†" : "Online now"}
              </small>
            </span>
            <button onClick={() => setChatOpen(false)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="chat-body">
            <div className="chat-time">{lang === "ar" ? "Ø§Ù„ÙŠÙˆÙ…ØŒ Ø§Ù„Ø¢Ù†" : "TODAY, NOW"}</div>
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
              {["Whatâ€™s your signature dish?", "Something light", "No dairy"].map((s) => (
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
              placeholder={lang === "ar" ? "Ø§Ø³Ø£Ù„ Ù„ÙŠÙ„ÙŠ..." : "Ask Lily anything..."}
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
                  Rose Harissa Salmon Ã— 2<br />
                  Celia Citrus Fizz Ã— 1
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
                  <small>{o.date} Â· 3 items</small>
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
            <small>UI demo only â€” no account will be created.</small>
          </div>
        </div>
      )}
    </div>
  );
}


