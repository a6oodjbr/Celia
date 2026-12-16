import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { MenuItem } from "../../types/menu";
import { askLily as askLilyApi } from "../../services/api";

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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [popularOnly, setPopularOnly] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [page, setPage] = useState(1);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      from: "lily",
      text:
        lang === "ar"
          ? "مرحباً، أنا ليلي. ماذا ترغب أن تتناول اليوم؟"
          : "Hi, I?m Lily. What are you in the mood for today?",
    },
  ]);
  const [typing, setTyping] = useState(false);
  const [customizationSelections, setCustomizationSelections] = useState<Record<string, string[]>>({});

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
  }, [category, maxPrice, menuItems, minPrice, popularOnly, query, sortBy]);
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
      user_id: `customer-table-${table}`,
      message: text,
      session_id: `table-${table}`,
    })
      .then((response) => {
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
              <button className="heart-btn" onClick={(event) => event.stopPropagation()}>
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
                <h2>{confirmed ? "Order confirmed" : "Your order"}</h2>
              </div>
              <button onClick={() => setCartOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            {confirmed ? (
              <div className="confirmation">
                <span>?</span>
                <h3>Thank you, Sarah</h3>
                  <p>Order #CL-1049 is confirmed. We?ve sent it to the kitchen.</p>
                <div className="status-line">
                  <i></i>
                  <span>
                    <b>Confirmed</b>
                    <small>Estimated arrival in 20?25 min</small>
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
                  <p>
                    <span>VAT (5%)</span>
                    <b>$ {roundedPrice(total * 0.05)}</b>
                  </p>
                  <p className="bill-total">
                    <span>Total</span>
                    <b>$ {roundedPrice(total * 1.05)}</b>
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
            <div className="suggestions">
              {["What?s your signature dish?", "Something light", "No dairy"].map((s) => (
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
                  Rose Harissa Salmon ? 2<br />
                  Celia Citrus Fizz ? 1
                </span>
                <b>$ 220</b>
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
                  <small>{o.date} ? 3 items</small>
                </span>
                <strong>$ {o.total}</strong>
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
            <small>UI demo only ? no account will be created.</small>
          </div>
        </div>
      )}
    </div>
  );
}








