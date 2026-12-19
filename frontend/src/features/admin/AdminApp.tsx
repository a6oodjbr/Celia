import { useEffect, useState } from "react";
import type { Dispatch } from "react";
import { Icon } from "../../components/Icon";
import { playNotificationSound } from "../../services/notifications";
import type { IconName } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { Customer, Order } from "../../types/admin";
import type { MenuItem } from "../../types/menu";
import { adminUpdateOrderItems, createAdminOrder, createMenuItem, getAdminAnalytics, getAllOrders, getOrderWebSocketUrl, removeMenuItem, updateMenuItem, updateOrderStatus, type AdminAnalytics, type CustomerOrder, type MenuItemPayload } from "../../services/api";
import QRCode from "qrcode";

const adminNav = [
  ["home", "Overview"],
  ["orders", "Orders"],
  ["menu", "Menu"],
  ["qr", "QR & tables"],
  ["users", "Customers"],
] as [IconName, string][];

type AdminDraftItem = { item: MenuItem; quantity: number; customizations: string[] };

function mapAdminOrder(order: CustomerOrder, menuItems: MenuItem[] = []): Order {
  const total = order.order_items.reduce((sum, item) => {
    const menuItem = menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase());
    return sum + (menuItem?.price || 0) * item.quantity;
  }, 0);
  return {
    id: order.id,
    table: Number(order.user_id.match(/table-(\d+)/)?.[1] || 0),
    customer: order.user_id,
    phone: "—",
    items: order.order_items.map((item) => `${item.name} × ${item.quantity}`).join(", "),
    total,
    status: order.status.charAt(0).toUpperCase() + order.status.slice(1),
    time: new Date(order.submitted_at).toLocaleString(),
    orderItems: order.order_items,
  };
}

const blankMenuItem = (): MenuItem => ({
  id: 0,
  name: "",
  nameAr: "",
  description: "",
  descriptionAr: "",
  price: 0,
  calories: 0,
  category: "Mains",
  image: "/assets/celia-salmon.png",
  ingredients: [],
  tags: [],
  customizations: [],
  popular: false,
  available: true,
  rating: 4.5,
  time: "15 min",
});

export function AdminApp({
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [orderList, setOrderList] = useState<Order[]>([]);
  const [analyticsRefreshVersion, setAnalyticsRefreshVersion] = useState(0);
  const [analyticsPeriod, setAnalyticsPeriod] = useState("7d");
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const customerList: Customer[] = [];
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [menuList, setMenuList] = useState(menuItems);
  const menuCategories = Array.from(new Set(["Mains", "Starters", "Desserts", ...menuList.map((item) => item.category)])).sort();
  const [itemEditor, setItemEditor] = useState<MenuItem | null>(null);
  const [notice, setNotice] = useState("");
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newOrderTable, setNewOrderTable] = useState("5");
  const [newOrderItems, setNewOrderItems] = useState<AdminDraftItem[]>([]);
  const [tables, setTables] = useState(() => Array.from({ length: 12 }, (_, index) => index + 1));
  const [editingOrder, setEditingOrder] = useState(false);
  const [editingOrderItems, setEditingOrderItems] = useState<Order["orderItems"]>([]);
  const [menuDraft, setMenuDraft] = useState<MenuItem | null>(null);
  const [customizationsText, setCustomizationsText] = useState("[]");
  useEffect(() => setMenuList(menuItems), [menuItems]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void getAdminAnalytics(analyticsPeriod).then(setAnalytics).catch(console.error);
    }, analyticsRefreshVersion === 0 ? 0 : 150);
    return () => window.clearTimeout(timer);
  }, [analyticsPeriod, analyticsRefreshVersion]);
  useEffect(() => {
    setMenuDraft(itemEditor);
    setCustomizationsText(JSON.stringify(itemEditor?.customizations || [], null, 2));
  }, [itemEditor]);
  useEffect(() => {
    setEditingOrder(false);
    setEditingOrderItems(selectedOrder?.orderItems || []);
  }, [selectedOrder?.id]);
  const loadOrders = () => getAllOrders().then((rows) => {
    const mapped = rows.map((order) => ({
      id: order.id,
      table: Number(order.user_id.match(/table-(\d+)/)?.[1] || 0),
      customer: order.user_id,
      phone: "—",
      items: order.order_items.map((item) => `${item.name} × ${item.quantity}`).join(", "),
      total: order.order_items.reduce((sum, item) => sum + (menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0) * item.quantity, 0),
      status: order.status.charAt(0).toUpperCase() + order.status.slice(1),
      time: new Date(order.submitted_at).toLocaleString(),
      orderItems: order.order_items,
    }));
    setOrderList(mapped);
    setSelectedOrder((current) => current ? mapped.find((order) => order.id === current.id) || current : current);
  }).catch(console.error);
  useEffect(() => {
    void loadOrders();
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let disposed = false;
    let attempts = 0;
    let connectedBefore = false;
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl("/api/orders/ws/admin"));
      socket.onopen = () => {
        const wasReconnect = connectedBefore;
        connectedBefore = true;
        attempts = 0;
        if (wasReconnect) {
          void loadOrders();
          setAnalyticsRefreshVersion((version) => version + 1);
        }
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { type?: string; order?: CustomerOrder };
          if (!(message.type === "order.new" || message.type === "order.updated") || !message.order) return;
          const mapped = mapAdminOrder(message.order, menuItems);
          if (message.type === "order.new") {
            playNotificationSound("new-order");
            setNotice(`There is a new order: ${mapped.id}`);
            window.setTimeout(() => setNotice(""), 30 * 60 * 1000);
          }
          setOrderList((list) => [mapped, ...list.filter((order) => order.id !== mapped.id)]);
          setSelectedOrder((current) => current?.id === mapped.id ? mapped : current);
          setAnalyticsRefreshVersion((version) => version + 1);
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
  }, []);
  const updateStatus = async (id: string, status: string) => {
    try {
      const updated = await updateOrderStatus(id, status.toLowerCase());
      const nextStatus = updated.status.charAt(0).toUpperCase() + updated.status.slice(1);
      setOrderList((list) => list.map((o) => (o.id === id ? { ...o, status: nextStatus } : o)));
      setSelectedOrder((o) => (o?.id === id ? { ...o, status: nextStatus } : o));
      setNotice(`${id} updated to ${nextStatus}`);
      setTimeout(() => setNotice(""), 2200);
    } catch (error) {
      console.error(error);
      setNotice("Unable to update this order.");
    }
  };
  const saveEditedOrder = async () => {
    if (!selectedOrder || !editingOrderItems.length) return;
    try {
      const updated = await adminUpdateOrderItems(selectedOrder.id, editingOrderItems);
      const mapped = mapAdminOrder(updated, menuItems);
      setOrderList((list) => list.map((order) => order.id === mapped.id ? mapped : order));
      setSelectedOrder(mapped);
      setEditingOrder(false);
      setNotice("Order updated and sent to the customer.");
      setTimeout(() => setNotice(""), 2500);
    } catch (error) {
      console.error(error);
      setNotice("Unable to edit this order.");
    }
  };
  const saveMenuItem = async () => {
    if (!menuDraft || !menuDraft.name.trim() || !menuDraft.category.trim()) {
      setNotice("Name and category are required.");
      return;
    }
    let customizations = menuDraft.customizations || [];
    try {
      const parsed = JSON.parse(customizationsText);
      if (!Array.isArray(parsed)) throw new Error("Customizations must be an array");
      customizations = parsed;
    } catch {
      setNotice("Customizations must be valid JSON.");
      return;
    }
    const payload: MenuItemPayload = {
      name: menuDraft.name.trim(),
      category: menuDraft.category,
      description: menuDraft.description,
      price: menuDraft.price,
      calories: menuDraft.calories || 0,
      image: menuDraft.image.trim(),
      ingredients: menuDraft.ingredients || [],
      tags: menuDraft.tags || [],
      popular: Boolean(menuDraft.popular),
      customizations,
    };
    try {
      if (menuDraft.backendId) await updateMenuItem(menuDraft.backendId, payload);
      else await createMenuItem(payload);
      setItemEditor(null);
      setNotice("Menu updated and published to customers.");
      setTimeout(() => setNotice(""), 2500);
    } catch (error) {
      console.error(error);
      setNotice("Unable to save this menu item.");
    }
  };
  const deleteMenuItem = async () => {
    if (!menuDraft?.backendId) return;
    try {
      await removeMenuItem(menuDraft.backendId);
      setItemEditor(null);
      setNotice("Menu item removed and hidden from customers.");
      setTimeout(() => setNotice(""), 2500);
    } catch (error) {
      console.error(error);
      setNotice("Unable to remove this menu item.");
    }
  };
  const createNewOrder = async () => {
    if (!newOrderTable.trim() || !newOrderItems.length) return;
    try {
      await createAdminOrder(`customer-table-${newOrderTable.trim()}`, newOrderItems.map(({ item, quantity, customizations }) => ({ name: item.name, quantity, customizations })));
      setNewOrderOpen(false);
      setNewOrderItems([]);
      setNotice("Order created successfully.");
      window.setTimeout(() => setNotice(""), 2500);
    } catch (error) {
      console.error(error);
      setNotice("Unable to create this order.");
    }
  };
  return (
    <div className="admin-shell">
      {mobileNavOpen && <button className="admin-nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      {mobileNavOpen && <aside className="admin-mobile-drawer">
        <Logo />
        <nav>{adminNav.map(([icon, label]) => <button key={label} className={page === label ? "active" : ""} onClick={() => { setPage(label); setMobileNavOpen(false); }}><Icon name={icon} /><span>{label}</span>{label === "Orders" && <b>{orderList.filter((order) => !["Completed", "Cancelled"].includes(order.status)).length}</b>}</button>)}</nav>
      </aside>}
      <aside className={`admin-sidebar ${mobileNavOpen ? "open" : ""}`}>
        <Logo />
        <nav>
          {adminNav.map(([icon, label]) => (
            <button
              key={label}
              className={page === label ? "active" : ""}
              onClick={() => { setPage(label); setMobileNavOpen(false); }}
            >
              <Icon name={icon} />
              <span>{label}</span>
              {label === "Orders" && <b>{orderList.filter((order) => !["Completed", "Cancelled"].includes(order.status)).length}</b>}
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
            <button className="admin-mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Icon name="menu" size={21} /></button>
            <p className="eyebrow">CELIA RESTAURANT</p>
            <h1>{page}</h1>
          </div>
          <div className="admin-actions">
            <UtilityButtons {...{ lang, setLang, dark, setDark }} />
            <button className="icon-btn bell-admin"><Icon name="bell" size={19} /></button>
            <button
              className="open-customer"
              onClick={() => {
                window.location.href = customerUrl(5);
              }}
            >
              Customer view <Icon name="arrow" size={16} />
            </button>
          </div>
        </header>
        {notice && (
          <div className="admin-notice">
            <span>?</span>
            {notice}
          </div>
        )}
        {page === "Overview" && <Dashboard setPage={setPage} menuItems={menuItems} orders={orderList} period={analyticsPeriod} setPeriod={setAnalyticsPeriod} analytics={analytics} />}
        {page === "Orders" && <OrdersPage orders={orderList} menuItems={menuList} onSelect={setSelectedOrder} onNewOrder={() => setNewOrderOpen(true)} />}
        {page === "Menu" && (
          <MenuPage items={menuList} setItems={setMenuList} onEdit={setItemEditor} onAdd={() => setItemEditor(blankMenuItem())} />
        )}
        {page === "QR & tables" && <QrPage tables={tables} setTables={setTables} />}
        {page === "Customers" && <CustomersPage customers={customerList} />}
      </main>
      {newOrderOpen && (
        <AdminNewOrderModal
          table={newOrderTable}
          tables={tables}
          setTable={setNewOrderTable}
          menuItems={menuList}
          draftItems={newOrderItems}
          setDraftItems={setNewOrderItems}
          onClose={() => { setNewOrderOpen(false); setNewOrderItems([]); }}
          onCreate={() => void createNewOrder()}
        />
      )}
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
                <b>$ {Math.round(selectedOrder.total)}</b>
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
              {(editingOrder ? editingOrderItems : selectedOrder.orderItems).map((item, index) => (
                <div key={`${item.name}-${index}`}>
                  <img src={menuItems.find((menuItem) => menuItem.name === item.name)?.image || "/assets/celia-salmon.png"} />
                  <span>
                    <b>{item.name}</b>
                    <small>{item.customizations?.join(", ") || "No customizations"}</small>
                  </span>
                  {editingOrder ? (
                    <span className="admin-order-quantity">
                      <button onClick={() => setEditingOrderItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Math.max(1, entry.quantity - 1) } : entry))}>−</button>
                      <strong>{item.quantity}</strong>
                      <button onClick={() => setEditingOrderItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Math.min(100, entry.quantity + 1) } : entry))}>+</button>
                      <button className="remove-order-item" disabled={editingOrderItems.length <= 1} onClick={() => setEditingOrderItems((items) => items.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                    </span>
                  ) : <strong>× {item.quantity}</strong>}
                </div>
              ))}
            </div>
            <label className="notes">
              <span>Special instructions</span>
              <p>No special instructions</p>
            </label>
            <div className="status-editor">
              <span>Update status</span>
              <div>
                {["Sent", "Confirmed", "Preparing", "Ready", "Completed", "Cancelled"].map((s) => (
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
              {editingOrder ? (
                <>
                  <button onClick={() => { setEditingOrder(false); setEditingOrderItems(selectedOrder.orderItems); }}>Discard</button>
                  <button className="primary-small" onClick={() => void saveEditedOrder()}>Save changes</button>
                </>
              ) : <button disabled={selectedOrder.status === "Completed" || selectedOrder.status === "Cancelled"} onClick={() => setEditingOrder(true)}>
                <Icon name="edit" size={17} />
                Edit order
              </button>}
            </div>
          </aside>
        </div>
      )}
      {itemEditor && menuDraft && (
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
            <img className="editor-image" src={menuDraft.image || "/assets/celia-salmon.png"} alt={menuDraft.name || "Food item preview"} />
            <div className="form-grid">
              <label>
                <span>Title / name</span>
                <input required minLength={1} value={menuDraft.name} onChange={(event) => setMenuDraft({ ...menuDraft, name: event.target.value })} />
              </label>
              <label className="wide">
                <span>Description</span>
                <textarea value={menuDraft.description} onChange={(event) => setMenuDraft({ ...menuDraft, description: event.target.value })} />
              </label>
              <label>
                <span>Price ($)</span>
                <input type="number" min="0" step="0.01" value={menuDraft.price} onChange={(event) => setMenuDraft({ ...menuDraft, price: Math.max(0, Number(event.target.value) || 0) })} />
              </label>
              <label>
                <span>Calories</span>
                <input type="number" min="0" step="1" value={menuDraft.calories || 0} onChange={(event) => setMenuDraft({ ...menuDraft, calories: Math.max(0, Number(event.target.value) || 0) })} />
              </label>
              <label>
                <span>Category</span>
                <select value={menuDraft.category} onChange={(event) => setMenuDraft({ ...menuDraft, category: event.target.value })}>
                  {menuCategories.map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="wide">
                <span>Image URL</span>
                <input type="url" value={menuDraft.image} onChange={(event) => setMenuDraft({ ...menuDraft, image: event.target.value })} placeholder="https://..." />
                <input type="file" accept="image/*" onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setMenuDraft((draft) => draft ? { ...draft, image: String(reader.result || "") } : draft);
                  reader.readAsDataURL(file);
                }} />
              </label>
              <label>
                <span>Ingredients</span>
                <input value={(menuDraft.ingredients || []).join(", ")} onChange={(event) => setMenuDraft({ ...menuDraft, ingredients: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="Ingredient 1, Ingredient 2" />
              </label>
              <label>
                <span>Tags</span>
                <input value={(menuDraft.tags || []).join(", ")} onChange={(event) => setMenuDraft({ ...menuDraft, tags: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="spicy, popular" />
              </label>
              <label className="wide">
                <span>Customizations (JSON)</span>
                <textarea
                  value={customizationsText}
                  onChange={(event) => {
                    setCustomizationsText(event.target.value);
                    try {
                      const customizations = JSON.parse(event.target.value);
                      if (Array.isArray(customizations)) setMenuDraft({ ...menuDraft, customizations });
                    } catch { /* Keep the last valid value while JSON is being typed. */ }
                  }}
                  placeholder='[{"id":"size","name":"Size","minSelections":0,"options":[]}]'
                />
              </label>
              <label className="form-checkbox">
                <input type="checkbox" checked={Boolean(menuDraft.popular)} onChange={(event) => setMenuDraft({ ...menuDraft, popular: event.target.checked })} />
                <span>Popular item</span>
              </label>
            </div>
            <button className="primary-btn" onClick={() => void saveMenuItem()}>
              Save changes
            </button>
            {menuDraft.backendId && <button className="danger menu-delete-button" onClick={() => void deleteMenuItem()}>Delete item</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function Dashboard({
  setPage,
  menuItems,
  orders,
  period,
  setPeriod,
  analytics,
}: {
  setPage: (p: string) => void;
  menuItems: MenuItem[];
  orders: Order[];
  period: string;
  setPeriod: (period: string) => void;
  analytics: AdminAnalytics | null;
}) {
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const status = analytics?.status_counts || {};
  const cards = [
    ["Total orders", String(analytics?.total_orders ?? 0), "Live period", "orders"],
    ["Sent", String(status.sent ?? 0).padStart(2, "0"), "Needs acceptance", "clock"],
    ["Preparing", String(status.preparing ?? 0).padStart(2, "0"), "In the kitchen", "sparkle"],
    ["Revenue", `$ ${Math.round(analytics?.revenue ?? 0).toLocaleString()}`, "Live period", "trend"],
  ] as [string, string, string, IconName][];
  const maxValue = Math.max(...(analytics?.series.map((point) => point.value) || [0]), 0);
  const axisMax = Math.max(1, Math.ceil(maxValue / 5) * 5);
  const axisLabels = [axisMax, axisMax * 0.75, axisMax * 0.5, axisMax * 0.25, 0];
  const chartPoints = (analytics?.series || []).map((point, index, all) => ({
    ...point,
    x: (index / Math.max(all.length - 1, 1)) * 620,
    y: 175 - (point.value / axisMax) * 150,
  }));
  const points = chartPoints.map((point) => `${point.x},${point.y}`).join(" ");
  const totalStatus = Math.max(analytics?.total_orders ?? 0, 1);
  const completedEnd = ((status.completed ?? 0) / totalStatus) * 100;
  const preparingEnd = completedEnd + ((status.preparing ?? 0) / totalStatus) * 100;
  const readyEnd = preparingEnd + ((status.ready ?? 0) / totalStatus) * 100;
  const pendingEnd = readyEnd + ((status.sent ?? 0) / totalStatus) * 100;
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
            <select value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="2w">Last 2 weeks</option><option value="month">Last month</option><option value="year">Last year</option>
            </select>
          </div>
          <div className="revenue-total">
            <strong>$ {Math.round(analytics?.revenue ?? 0).toLocaleString()}</strong>
            <span>
              <Icon name="trend" size={14} /> Live
            </span>
            <small>from the selected period</small>
          </div>
          <div className="chart">
            <div className="y-labels">
              {axisLabels.map((value) => <span key={value}>{value.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>)}
            </div>
            <svg viewBox="0 0 620 190" preserveAspectRatio="none">
              <defs>
                <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#c98291" stopOpacity=".3" />
                  <stop offset="1" stopColor="#c98291" stopOpacity="0" />
                </linearGradient>
              </defs>
              <polyline className="area" points={`${points} 620,190 0,190`} />
              <polyline className="line" points={points} />
              {chartPoints.map((point, index) => (
                <circle
                  key={`${point.label}-${index}`}
                  cx={point.x}
                  cy={point.y}
                  r={hoveredPoint === index ? 6 : 4}
                  onMouseEnter={() => setHoveredPoint(index)}
                  onMouseLeave={() => setHoveredPoint(null)}
                >
                  <title>{`${point.label}: $ ${point.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}</title>
                </circle>
              ))}
            </svg>
            {hoveredPoint !== null && chartPoints[hoveredPoint] && (
              <div className="chart-tooltip" style={{ left: `${(chartPoints[hoveredPoint].x / 620) * 100}%`, top: `${(chartPoints[hoveredPoint].y / 190) * 100}%` }}>
                <b>{chartPoints[hoveredPoint].label}</b>
                <span>$ {chartPoints[hoveredPoint].value.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
              </div>
            )}
            <div className="x-labels">
              {(analytics?.series || []).map((point) => <span key={point.label}>{point.label}</span>)}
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
            <div className="donut" style={{ background: `conic-gradient(var(--rose) 0 ${completedEnd}%, #dfb093 ${completedEnd}% ${preparingEnd}%, #6b8eb4 ${preparingEnd}% ${readyEnd}%, #d9ad55 ${readyEnd}% ${pendingEnd}%, #d8ccca ${pendingEnd}%)` }}>
              <span>
                <strong>{analytics?.total_orders ?? 0}</strong>
                <small>Total</small>
              </span>
            </div>
            <div className="donut-legend">
              <p>
                <i className="rose"></i>
                <span>Completed</span>
                <b>{status.completed ?? 0}</b>
              </p>
              <p>
                <i className="peach"></i>
                <span>Preparing</span>
                <b>{status.preparing ?? 0}</b>
              </p>
              <p>
                <i className="blue"></i>
                <span>Ready</span>
                <b>{status.ready ?? 0}</b>
              </p>
              <p>
                <i className="gold"></i>
                <span>Needs acceptance</span>
                <b>{status.sent ?? 0}</b>
              </p>
              <p>
                <i className="gray"></i>
                <span>Cancelled</span>
                <b>{status.cancelled ?? 0}</b>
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
        <OrderTable orders={orders.slice(0, 4)} menuItems={menuItems} onSelect={() => setPage("Orders")} />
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
  menuItems = [],
  onSelect,
}: {
  orders: Order[];
  menuItems?: MenuItem[];
  onSelect: (o: Order) => void;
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
                  <b>$ {Math.round(o.total || o.orderItems.reduce((sum, item) => sum + (menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0) * item.quantity, 0))}</b>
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
  menuItems,
  onSelect,
  onNewOrder,
}: {
  orders: Order[];
  menuItems: MenuItem[];
  onSelect: (o: Order) => void;
  onNewOrder: () => void;
}) {
  const [filter, setFilter] = useState("All");
  const filtered = filter === "All" ? list : list.filter((o) => o.status === (filter === "Pending" ? "Sent" : filter));
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search order, customer or table..." />
        </label>
        <button className="filter-button">= Filters</button>
        <button className="primary-small" onClick={onNewOrder}>+ New order</button>
      </div>
      <div className="order-filter-tabs">
        {["All", "Sent", "Confirmed", "Preparing", "Ready", "Completed", "Cancelled"].map(
          (x) => (
            <button className={filter === x ? "active" : ""} onClick={() => setFilter(x)} key={x}>
              {x}
              {(() => {
                const status = x;
                const count = x === "All" ? list.length : list.filter((order) => order.status === status).length;
                return count > 0 ? <span>{count}</span> : null;
              })()}
            </button>
          ),
        )}
      </div>
      <section className="panel orders-panel">
        <OrderTable orders={filtered} menuItems={menuItems} onSelect={onSelect} />
      </section>
    </div>
  );
}

function AdminNewOrderModal({
  table,
  tables,
  setTable,
  menuItems,
  draftItems,
  setDraftItems,
  onClose,
  onCreate,
}: {
  table: string;
  tables: number[];
  setTable: (value: string) => void;
  menuItems: MenuItem[];
  draftItems: AdminDraftItem[];
  setDraftItems: Dispatch<React.SetStateAction<AdminDraftItem[]>>;
  onClose: () => void;
  onCreate: () => void;
}) {
  const [menuSearch, setMenuSearch] = useState("");
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [customizationDraft, setCustomizationDraft] = useState<string[]>([]);
  const addItem = (item: MenuItem) => setDraftItems((current) => {
    const existing = current.find((entry) => entry.item.id === item.id);
    return existing
      ? current.map((entry) => entry.item.id === item.id ? { ...entry, quantity: Math.min(100, entry.quantity + 1) } : entry)
      : [...current, { item, quantity: 1, customizations: [] }];
  });
  const confirmCustomization = () => {
    if (!customizingItem) return;
    setDraftItems((current) => {
      const existing = current.find((entry) => entry.item.id === customizingItem.id && JSON.stringify(entry.customizations) === JSON.stringify(customizationDraft));
      return existing
        ? current.map((entry) => entry === existing ? { ...entry, quantity: Math.min(100, entry.quantity + 1) } : entry)
        : [...current, { item: customizingItem, quantity: 1, customizations: customizationDraft }];
    });
    setCustomizingItem(null);
    setCustomizationDraft([]);
  };
  const updateItem = (id: number, update: (item: AdminDraftItem) => AdminDraftItem) => setDraftItems((current) => current.map((entry) => entry.item.id === id ? update(entry) : entry));
  return (
    <div className="modal-layer" onMouseDown={onClose}>
      <div className="admin-new-order-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer-head">
          <div><p className="eyebrow">NEW ORDER</p><h2>Create order</h2></div>
          <button onClick={onClose}><Icon name="close" /></button>
        </div>
        <label className="admin-table-field"><span>Table</span><select value={table} onChange={(event) => setTable(event.target.value)}>{tables.map((tableNumber) => <option key={tableNumber} value={String(tableNumber)}>Table {tableNumber}</option>)}</select></label>
        <div className="admin-new-order-layout">
          <section>
            <h3>Available menu</h3>
            <input className="admin-order-menu-search" value={menuSearch} onChange={(event) => setMenuSearch(event.target.value)} placeholder="Search available food..." />
            <div className="admin-order-food-grid">
              {menuItems.filter((item) => item.available && `${item.name} ${item.category}`.toLowerCase().includes(menuSearch.toLowerCase())).map((item) => (
                <button className="admin-order-food-card" key={item.id} onClick={() => { setCustomizingItem(item); setCustomizationDraft([]); }}>
                  <img src={item.image} alt="" />
                  <strong>{item.name}</strong>
                  <small>$ {item.price.toFixed(2)}</small>
                  <span>Add</span>
                </button>
              ))}
            </div>
          </section>
          <section className="admin-order-cart">
            <h3>Order items</h3>
            {!draftItems.length && <p className="admin-empty-order">Select food from the menu.</p>}
            {draftItems.map((entry) => (
              <div className="admin-draft-item" key={entry.item.id}>
                <img src={entry.item.image} alt="" />
                <div><strong>{entry.item.name}</strong><small>$ {(entry.item.price * entry.quantity).toFixed(2)}</small></div>
                <div className="admin-draft-quantity"><button onClick={() => updateItem(entry.item.id, (value) => ({ ...value, quantity: Math.max(1, value.quantity - 1) }))}>−</button><b>{entry.quantity}</b><button onClick={() => updateItem(entry.item.id, (value) => ({ ...value, quantity: Math.min(100, value.quantity + 1) }))}>+</button></div>
                <button className="admin-remove-draft" onClick={() => setDraftItems((current) => current.filter((value) => value.item.id !== entry.item.id))}>Remove</button>
              </div>
            ))}
            <button className="primary-btn" disabled={!draftItems.length || !table.trim()} onClick={onCreate}>Create order</button>
          </section>
        </div>
        {customizingItem && (
          <div className="admin-customization-layer" onMouseDown={() => setCustomizingItem(null)}>
            <div className="admin-customization-modal" onMouseDown={(event) => event.stopPropagation()}>
              <img src={customizingItem.image} alt="" />
              <div><p className="eyebrow">CUSTOMIZE ITEM</p><h3>{customizingItem.name}</h3></div>
              {(customizingItem.customizations || []).length === 0 ? <p className="admin-empty-order">This item has no customization options.</p> : (customizingItem.customizations || []).map((group) => (
                <div className="admin-customization-options" key={group.id}><small>{group.name}</small>{group.options.map((option) => { const label = `${group.name}: ${option.name}`; return <button className={customizationDraft.includes(label) ? "active" : ""} key={option.id} onClick={() => setCustomizationDraft((current) => current.includes(label) ? current.filter((item) => item !== label) : [...current, label])}>{option.name}</button>; })}</div>
              ))}
              <div className="admin-customization-actions"><button onClick={() => setCustomizingItem(null)}>Cancel</button><button className="primary-small" onClick={confirmCustomization}>Add to order</button></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
function MenuPage({
  items,
  setItems,
  onEdit,
  onAdd,
}: {
  items: MenuItem[];
  setItems: Dispatch<React.SetStateAction<MenuItem[]>>;
  onEdit: (i: MenuItem) => void;
  onAdd: () => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [page, setPage] = useState(1);
  const pageSize = 6;
  const categories = ["All", ...Array.from(new Set(items.map((item) => item.category))).sort()];
  const filteredItems = items.filter((item) =>
    (category === "All" || item.category === category) &&
    `${item.name} ${item.nameAr} ${item.description}`.toLowerCase().includes(query.toLowerCase()),
  );
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const visibleItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search menu items..." />
        </label>
        <select className="menu-category-filter" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
          {categories.map((itemCategory) => <option key={itemCategory} value={itemCategory}>{itemCategory}</option>)}
        </select>
        <button className="primary-small" onClick={onAdd}>
          + Add item
        </button>
      </div>
      <div className="menu-admin-grid">
        {visibleItems.map((item) => (
          <article key={item.id}>
            <img src={item.image} />
            <div className="admin-food-info">
              <span className="food-tag">{item.category}</span>
              <button className="more-btn">
                <Icon name="more" size={17} />
              </button>
              <h3>{item.name}</h3>
              <p>{item.nameAr}</p>
              <strong>$ {Math.round(item.price)}</strong>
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
      <div className="admin-pagination">
        <span>{filteredItems.length} items</span>
        <button disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
        <b>{page} / {pageCount}</b>
        <button disabled={page === pageCount} onClick={() => setPage((current) => current + 1)}>Next</button>
      </div>
    </div>
  );
}
function customerUrl(table: number) {
  const configuredUrl = import.meta.env.VITE_CUSTOMER_URL as string | undefined;
  const baseUrl = configuredUrl || (
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
      ? `${window.location.protocol}//${window.location.hostname}:5173`
      : window.location.origin
  );
  return `${baseUrl.replace(/\/$/, "")}/?table=${table}`;
}

function TableQrCard({ table }: { table: number }) {
  const [src, setSrc] = useState("");
  const url = customerUrl(table);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#49383d", light: "#ffffff" },
    }).then((dataUrl) => {
      if (!cancelled) setSrc(dataUrl);
    }).catch(console.error);
    return () => { cancelled = true; };
  }, [url]);

  const download = () => {
    if (!src) return;
    const link = document.createElement("a");
    link.href = src;
    link.download = `celia-table-${String(table).padStart(2, "0")}-qr.png`;
    link.click();
  };

  const print = () => {
    if (!src) return;
    const printWindow = window.open("", "_blank", "width=500,height=600");
    if (!printWindow) return;
    printWindow.document.write(`<!doctype html><title>Table ${table} QR code</title><style>body{font-family:Arial;text-align:center;padding:32px}img{width:320px;max-width:100%}</style><h1>Table ${table}</h1><img src="${src}" alt="QR code for table ${table}"><p>${url}</p>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.onafterprint = () => printWindow.close();
    printWindow.print();
  };

  return (
    <article className={table === 5 ? "active" : ""}>
      <div className="qr-card-head">
        <span>Table</span>
        <b>{String(table).padStart(2, "0")}</b>
        <i>{table === 5 ? "Occupied" : "Available"}</i>
      </div>
      <div className="qr-code">
        {src ? <img src={src} alt={`QR code for table ${table}`} /> : <span>Generating…</span>}
      </div>
      <small>{url}</small>
      <div>
        <button onClick={download} disabled={!src}>
          <Icon name="download" size={15} /> Download
        </button>
        <button onClick={print} disabled={!src}>Print</button>
      </div>
    </article>
  );
}

function QrPage({ tables, setTables }: { tables: number[]; setTables: Dispatch<React.SetStateAction<number[]>> }) {
  return (
    <div className="page-content">
      <div className="page-toolbar qr-toolbar">
        <div>
          <p>{tables.length} dining tables</p>
          <small>Each table has a unique ordering link</small>
        </div>
        <button className="primary-small" onClick={() => setTables((all) => [...all, all.length + 1])}>+ Add table</button>
      </div>
      <div className="qr-grid">
        {tables.map((table) => <TableQrCard key={table} table={table} />)}
      </div>
    </div>
  );
}
function CustomersPage({ customers }: { customers: Customer[] }) {
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search by name or phone number..." />
        </label>
        <button className="filter-button">= Segments</button>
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
                  <b>$ {Math.round(c.spent)}</b>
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


