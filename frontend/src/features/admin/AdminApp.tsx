import DatePicker, { localDay, useToday } from "../../components/DatePicker";
import { useText, translate, Language, useMenuName, categoryLabel } from "../../language";
import { useEffect, useState, useRef, useContext } from "react";
import type { Dispatch } from "react";
import { Icon } from "../../components/Icon";
import { playNotificationSound } from "../../services/notifications";
import type { IconName } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { Order } from "../../types/admin";
import type { MenuItem } from "../../types/menu";
import { listTables, addTable, type DiningTable, adminToken, adminUpdateOrderItems, createAdminOrder, createMenuItem, getAdminAnalytics, getOrdersForDay, getOrderWebSocketUrl, removeMenuItem, updateMenuItem, updateOrderStatus, type AdminAnalytics, type CustomerOrder, type MenuItemPayload } from "../../services/api";
import QRCode from "qrcode";

const workflow = ["Sent", "Confirmed", "Preparing", "Ready", "Completed"];
function canAdvance(current: string, next: string) {
  const index = workflow.indexOf(current);
  return index >= 0 && current !== "Completed" && (next === "Cancelled" || next === workflow[index + 1]);
}

const adminNav = [
  ["home", "Overview"],
  ["orders", "Orders"],
  ["menu", "Menu"],
  ["qr", "QR & tables"],

] as [IconName, string][];

type AdminDraftItem = { item: MenuItem; quantity: number; customizations: string[] };

function mapAdminOrder(order: CustomerOrder, menuItems: MenuItem[] = []): Order {
  const total = order.order_items.reduce((sum, item) => {
    const menuItem = menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase());
    return sum + (menuItem?.price || 0) * item.quantity;
  }, 0);
  return {
    id: order.id,
    minutes: order.estimated_minutes,
    table: order.table_number || Number(order.user_id.match(/table-(\d+)/)?.[1] || 0),
    customer: order.user_id,
    phone: "—",
    items: order.order_items.map((item) => `${item.name} × ${item.quantity}`).join(", "),
    total,
    status: order.status.charAt(0).toUpperCase() + order.status.slice(1),
    day: localDay(new Date(order.submitted_at)),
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
  const t = useText();
  const menuName = useMenuName(menuItems);
  const [connected, setConnected] = useState(false);
  const today = useToday();
  const [historyDay, setHistoryDay] = useState("");
  const day = historyDay || today;
  const [loadedDay, setLoadedDay] = useState("");
  const [ordersError, setOrdersError] = useState(false);
  const [reload, setReload] = useState(0);
  const pendingUpdates = useRef(new Set<string>());
  const menuRef = useRef(menuItems);
  menuRef.current = menuItems;
  const [minutes, setMinutes] = useState(15);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState("Overview");
  const navigate = (next: string) => {
    setHistoryDay("");
    setPage(next);
    setMobileNavOpen(false);
  };
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [orderList, setOrderList] = useState<Order[]>([]);
  const todaysOrders = orderList.filter(order => order.day === today);
  const selectedOrders = historyDay ? orderList.filter(order => order.day === day) : todaysOrders;
  const [analyticsRefreshVersion, setAnalyticsRefreshVersion] = useState(0);
  const [analyticsPeriod, setAnalyticsPeriod] = useState("7d");
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [menuList, setMenuList] = useState(menuItems);
  const menuCategories = Array.from(new Set(["Mains", "Starters", "Desserts", ...menuList.map((item) => item.category)])).sort();
  const [itemEditor, setItemEditor] = useState<MenuItem | null>(null);
  const [notice, setNotice] = useState("");
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [customerCode, setCustomerCode] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderError, setOrderError] = useState("");
  const clearRecipient = () => {
    setCustomerPhone("");
    setCustomerCode("");
    setOrderError("");
  };
  const [newOrderTable, setNewOrderTable] = useState("");
  const [newOrderItems, setNewOrderItems] = useState<AdminDraftItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [tableError, setTableError] = useState("");
  const reportTableError = (error: unknown) => {
    setTableError(error instanceof Error && error.message.includes("database/table_qr.sql")
      ? error.message : "Could not load tables.");
  };
  const [savingTable, setSavingTable] = useState(false);
  const [loadingTables, setLoadingTables] = useState(true);
  const loadTables = async () => {
    setLoadingTables(true);
    try {
      const rows = await listTables();
      setTables(rows);
      setNewOrderTable(current => current || String(rows[0]?.table_number ?? ""));
      setTableError("");
    } catch (error) { reportTableError(error); }
    finally { setLoadingTables(false); }
  };
  useEffect(() => { void loadTables(); }, []);
  const createTable = async () => {
    setSavingTable(true);
    try {
      const row = await addTable();
      setTables(current => [...current, row]);
      setNewOrderTable(current => current || String(row.table_number));
    } catch (error) { reportTableError(error); }
    finally { setSavingTable(false); }
  };
  const openCart = () => {
    if (tables.length) setNewOrderOpen(true);
    else navigate("QR & tables");
  };
  const [editingOrder, setEditingOrder] = useState(false);
  const [editingOrderItems, setEditingOrderItems] = useState<Order["orderItems"]>([]);
  const [menuDraft, setMenuDraft] = useState<MenuItem | null>(null);
  const [customizationsText, setCustomizationsText] = useState("[]");
  useEffect(() => setMenuList(menuItems), [menuItems]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void getAdminAnalytics(analyticsPeriod).then(result => { if (active) setAnalytics(result); }).catch(console.error);
    }, analyticsRefreshVersion === 0 ? 0 : 150);
    return () => { active = false; window.clearTimeout(timer); };
  }, [analyticsPeriod, analyticsRefreshVersion]);
  useEffect(() => {
    setMenuDraft(itemEditor);
    setCustomizationsText(JSON.stringify(itemEditor?.customizations || [], null, 2));
  }, [itemEditor]);
  useEffect(() => {
    setMinutes(selectedOrder?.minutes || 15);
    setEditingOrder(false);
    setEditingOrderItems(selectedOrder?.orderItems || []);
  }, [selectedOrder?.id, selectedOrder?.minutes]);
  useEffect(() => {
    let active = true;
    const changed = new Set<string>();
    pendingUpdates.current = changed;
    setOrdersError(false);
    void getOrdersForDay(day).then(rows => {
      if (!active) return;
      const snapshot = rows.map(row => mapAdminOrder(row, menuRef.current));
      // An event can arrive between starting the query and receiving its response.
      const updates = new Set(changed);
      setOrderList(current => [
        ...current.filter(order => (order.day === today && day !== today) || (order.day === day && updates.has(order.id))),
        ...snapshot.filter(order => order.day === day && !updates.has(order.id)),
      ]);
      setSelectedOrder(current => current && !updates.has(current.id)
        ? snapshot.find(order => order.id === current.id) || current : current);
      setLoadedDay(day);
    }).catch(() => { if (active) setOrdersError(true); });
    return () => { active = false; };
  }, [day, today, reload]);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let disposed = false;
    let attempts = 0;

    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl("/api/orders/ws/admin"));
      socket.onopen = () => {
        socket?.send(adminToken);
        setConnected(true);
        attempts = 0;
        setReload(version => version + 1);
        setAnalyticsRefreshVersion(version => version + 1);
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { type?: string; order?: CustomerOrder };
          if (!(message.type === "order.new" || message.type === "order.updated") || !message.order) return;
          pendingUpdates.current.add(message.order.id);
          const mapped = mapAdminOrder(message.order, menuRef.current);
          playNotificationSound(message.type === "order.new" ? "new-order" : "status");
          setNotice("#" + mapped.id.slice(0, 8) + " · " + translate(mapped.status, document.documentElement.lang));
          setOrderList((list) => [mapped, ...list.filter((order) => order.id !== mapped.id)]);
          setSelectedOrder((current) => current?.id === mapped.id ? mapped : current);
          setAnalyticsRefreshVersion((version) => version + 1);
        } catch (error) {
          console.error("Invalid order realtime event", error);
        }
      };
      socket.onclose = event => {
        setConnected(false);
        if (event.code === 4401) { window.location.reload(); return; }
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
      const updated = await updateOrderStatus(id, status.toLowerCase(), ["Preparing", "Confirmed"].includes(status) ? minutes : undefined);
      const mapped = mapAdminOrder(updated, menuItems);
      setOrderList(list => list.map(o => o.id === id ? mapped : o));
      setSelectedOrder(o => o?.id === id ? mapped : o);
      setNotice(t(mapped.status));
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
      name_ar: menuDraft.nameAr, description_ar: menuDraft.descriptionAr,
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
    if (creating || !newOrderTable.trim() || !newOrderItems.length) return;
    try {
      setCreating(true);
      setOrderError("");
      const created = await createAdminOrder(Number(newOrderTable), newOrderItems.map(({ item, quantity, customizations }) => ({ name: item.name, quantity, customizations })), customerCode, customerPhone);
      setOrderList(list => [mapAdminOrder(created, menuItems), ...list.filter(o => o.id !== created.id)]);
      setNewOrderOpen(false);
      setNewOrderItems([]);
      clearRecipient();
      setNotice(customerPhone.trim() || customerCode.trim() ? "Order linked. The customer will receive a Ready alert in the app." : "Order created successfully.");
      window.setTimeout(() => setNotice(""), 2500);
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : "";
      setOrderError(/phone number|customer code/i.test(message) ? message : "Unable to create this order.");
    } finally { setCreating(false); }
  };
  return (
    <div className="admin-shell">
      {mobileNavOpen && <button className="admin-nav-backdrop" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)} />}
      {mobileNavOpen && <aside className="admin-mobile-drawer">
        <Logo />
        <nav>{adminNav.map(([icon, label]) => <button key={label} className={page === label ? "active" : ""} onClick={() => { navigate(label); }}><Icon name={icon} /><span>{t(label)}</span>{label === "Orders" && <b>{todaysOrders.filter((order) => !["Completed", "Cancelled"].includes(order.status)).length}</b>}</button>)}</nav>
      </aside>}
      <aside className="admin-sidebar">
        <Logo />
        <nav>
          {adminNav.map(([icon, label]) => (
            <button
              key={label}
              className={page === label ? "active" : ""}
              onClick={() => { navigate(label); }}
            >
              <Icon name={icon} />
              <span>{t(label)}</span>
              {label === "Orders" && <b>{todaysOrders.filter((order) => !["Completed", "Cancelled"].includes(order.status)).length}</b>}
            </button>
          ))}
        </nav>
      </aside>
      <main className="admin-main">
        <header className="admin-header">
          <div>
            <button className="admin-mobile-menu" aria-label={t("Open navigation")} onClick={() => setMobileNavOpen(true)}><Icon name="menu" size={21} /></button>
            <p className="eyebrow">{t("CELIA RESTAURANT")}</p>
            <h1>{t(page)}</h1>
          </div>
          <div className="admin-actions">
            <UtilityButtons {...{ lang, setLang, dark, setDark }} />
            <button className="icon-btn" aria-label={t("Cart")} onClick={openCart}><Icon name="bag" />{newOrderItems.reduce((n, item) => n + item.quantity, 0)}</button>
            <button className="lang-btn" onClick={() => window.location.reload()}>{t("Lock")}</button>
          </div>
        </header>
        {notice && (
          <div className="admin-notice">
            <button onClick={() => setNotice("")}>×</button>
            {t(notice)}
          </div>
        )}
        {page === "Overview" && <Dashboard connected={connected} onSelect={setSelectedOrder} setPage={navigate} menuItems={menuItems} orders={todaysOrders} period={analyticsPeriod} setPeriod={setAnalyticsPeriod} analytics={analytics} />}
        {page === "Orders" && <OrdersPage
          day={day}
          onDayChange={value => setHistoryDay(value === today ? "" : value)}
          orders={selectedOrders}
          loading={loadedDay !== day}
          failed={ordersError}
          onRetry={() => setReload(version => version + 1)}
          menuItems={menuList}
          onSelect={setSelectedOrder}
          onNewOrder={openCart}
        />}
        {page === "Menu" && (
          <MenuPage items={menuList} setItems={setMenuList} onEdit={setItemEditor} onAdd={() => setItemEditor(blankMenuItem())} />
        )}
        {page === "QR & tables" && <QrPage tables={tables} busy={loadingTables || savingTable} failed={tableError} onAdd={createTable} onRetry={loadTables} />}
      </main>
      {newOrderOpen && (
        <AdminNewOrderModal
          customerCode={customerCode} setCustomerCode={value => { setOrderError(""); setCustomerCode(value); }}
          customerPhone={customerPhone} setCustomerPhone={value => { setOrderError(""); setCustomerPhone(value); }}
          orderError={orderError}
          table={newOrderTable}
          tables={tables.map(row => row.table_number)}
          setTable={value => { clearRecipient(); setNewOrderTable(value); }}
          menuItems={menuList}
          draftItems={newOrderItems}
          setDraftItems={setNewOrderItems}
          onClose={() => setNewOrderOpen(false)}
          creating={creating}
          onCreate={() => void createNewOrder()}
        />
      )}
      {selectedOrder && (
        <div className="drawer-layer admin-layer" onMouseDown={() => setSelectedOrder(null)}>
          <aside className="order-drawer" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">{t("ORDER DETAILS")}</p>
                <h2>{selectedOrder.id}</h2>
              </div>
              <button onClick={() => setSelectedOrder(null)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="order-detail-meta">
              <span>
                <small>{t("Table")}</small>
                <b>{selectedOrder.table}</b>
              </span>
              <span>
                <small>{t("Placed")}</small>
                <b>{selectedOrder.time}</b>
              </span>
              <span>
                <small>{t("Total")}</small>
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

            </div>
            <h3>{t("Order items")}</h3>
            <div className="detail-items">
              {(editingOrder ? editingOrderItems : selectedOrder.orderItems).map((item, index) => (
                <div key={`${item.name}-${index}`}>
                  <img src={menuItems.find((menuItem) => menuItem.name === item.name)?.image || "/assets/celia-salmon.png"} />
                  <span>
                    <b>{menuName(item.name)}</b>
                    <small>{item.customizations?.map(t).join(", ") || t("No customizations")}</small>
                  </span>
                  {editingOrder ? (
                    <span className="admin-order-quantity">
                      <button onClick={() => setEditingOrderItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Math.max(1, entry.quantity - 1) } : entry))}>−</button>
                      <strong>{item.quantity}</strong>
                      <button onClick={() => setEditingOrderItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Math.min(100, entry.quantity + 1) } : entry))}>+</button>
                      <button className="remove-order-item" disabled={editingOrderItems.length <= 1} onClick={() => setEditingOrderItems((items) => items.filter((_, itemIndex) => itemIndex !== index))}>{t("Remove")}</button>
                    </span>
                  ) : <strong>× {item.quantity}</strong>}
                </div>
              ))}
            </div>
            {["Sent", "Confirmed", "Preparing"].includes(selectedOrder.status) && <label className="admin-table-field">
              <span>{t("Estimated minutes")}</span>
              <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
                {Array.from({length: 48}, (_, i) => (i+1)*5).map(n => <option key={n}>{n}</option>)}
              </select>
              {selectedOrder.status !== "Sent" && <button onClick={() => updateStatus(selectedOrder.id, selectedOrder.status)}>{t("Save time")}</button>}
            </label>}
            <div className="status-editor">
              <span>{t("Update status")} · {t(selectedOrder.status)}</span>
              <div>
                {[...workflow, "Cancelled"].map((s) => (
                  <button
                    disabled={!canAdvance(selectedOrder.status, s)}
                    className={selectedOrder.status === s ? "active" : ""}
                    onClick={() => updateStatus(selectedOrder.id, s)}
                    key={s}
                  >
                    {t(s === "Confirmed" && selectedOrder.status === "Sent" ? "Accept" : s)}
                  </button>
                ))}
              </div>
            </div>
            <div className="drawer-footer">
              {editingOrder ? (
                <>
                  <button onClick={() => { setEditingOrder(false); setEditingOrderItems(selectedOrder.orderItems); }}>{t("Discard")}</button>
                  <button className="primary-small" onClick={() => void saveEditedOrder()}>{t("Save changes")}</button>
                </>
              ) : <button disabled={selectedOrder.status === "Completed" || selectedOrder.status === "Cancelled"} onClick={() => {setEditingOrderItems(selectedOrder.orderItems); setEditingOrder(true)}}>
                <Icon name="edit" size={17} />
                {t("Edit order")}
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
                <p className="eyebrow">{t("MENU ITEM")}</p>
                <h2>{t("Edit dish")}</h2>
              </div>
              <button onClick={() => setItemEditor(null)}>
                <Icon name="close" />
              </button>
            </div>
            <img className="editor-image" src={menuDraft.image || "/assets/celia-salmon.png"} alt={menuDraft.name || "Food item preview"} />
            <div className="form-grid">
              <label>
                <span>{t("Title / name")}</span>
                <input required minLength={1} value={menuDraft.name} onChange={(event) => setMenuDraft({ ...menuDraft, name: event.target.value })} />
              </label>
              <label className="wide">
                <span>الاسم بالعربية</span>
                <input dir="rtl" value={menuDraft.nameAr} onChange={e => setMenuDraft({...menuDraft, nameAr: e.target.value})} />
              </label>
              <label><span>الوصف بالعربية</span>
                <textarea dir="rtl" value={menuDraft.descriptionAr} onChange={e => setMenuDraft({...menuDraft, descriptionAr: e.target.value})} />
              </label>
              <label><span>{t("Description")}</span>
                <textarea value={menuDraft.description} onChange={(event) => setMenuDraft({ ...menuDraft, description: event.target.value })} />
              </label>
              <label>
                <span>{t("Price ($)")}</span>
                <input type="number" min="0" step="0.01" value={menuDraft.price} onChange={(event) => setMenuDraft({ ...menuDraft, price: Math.max(0, Number(event.target.value) || 0) })} />
              </label>
              <label>
                <span>{t("Calories")}</span>
                <input type="number" min="0" step="1" value={menuDraft.calories || 0} onChange={(event) => setMenuDraft({ ...menuDraft, calories: Math.max(0, Number(event.target.value) || 0) })} />
              </label>
              <label>
                <span>{t("Category")}</span>
                <select value={menuDraft.category} onChange={(event) => setMenuDraft({ ...menuDraft, category: event.target.value })}>
                  {menuCategories.map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="wide">
                <span>{t("Image URL")}</span>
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
                <span>{t("Ingredients")}</span>
                <input value={(menuDraft.ingredients || []).join(", ")} onChange={(event) => setMenuDraft({ ...menuDraft, ingredients: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="Ingredient 1, Ingredient 2" />
              </label>
              <label>
                <span>{t("Tags")}</span>
                <input value={(menuDraft.tags || []).join(", ")} onChange={(event) => setMenuDraft({ ...menuDraft, tags: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="spicy, popular" />
              </label>
              <label className="wide">
                <span>{t("Customizations (JSON)")}</span>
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
                <span>{t("Popular item")}</span>
              </label>
            </div>
            <button className="primary-btn" onClick={() => void saveMenuItem()}>
              {t("Save changes")}
            </button>
            {menuDraft.backendId && <button className="danger menu-delete-button" onClick={() => void deleteMenuItem()}>{t("Delete item")}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function Dashboard({
  connected,
  onSelect,
  setPage,
  menuItems,
  orders,
  period,
  setPeriod,
  analytics,
}: {
  onSelect: (order: Order) => void;
  connected: boolean;
  setPage: (p: string) => void;
  menuItems: MenuItem[];
  orders: Order[];
  period: string;
  setPeriod: (period: string) => void;
  analytics: AdminAnalytics | null;
}) {
  const t = useText();
  const lang = useContext(Language);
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
  const confirmedEnd = readyEnd + ((status.confirmed ?? 0) / totalStatus) * 100;
  const pendingEnd = confirmedEnd + ((status.sent ?? 0) / totalStatus) * 100;
  return (
    <div className="dashboard-content">
      <div className="date-row">
        <span>{new Date().toLocaleDateString(lang, { dateStyle: "long" })}</span>
        <div className="live-dot">
          <i></i>{t(connected ? "Live service" : "Reconnecting…")}
        </div>
      </div>
      <section className="metric-grid">
        {cards.map(([label, value, detail, icon], i) => (
          <article key={label}>
            <div className={`metric-icon c${i}`}>
              <Icon name={icon} />
            </div>
            <span>{t(label)}</span>
            <strong>{value}</strong>
            <small className={i === 1 ? "attention" : ""}>{t(detail)}</small>
          </article>
        ))}
      </section>
      <section className="dashboard-grid">
        <article className="panel revenue-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">{t("PERFORMANCE")}</p>
              <h2>{t("Revenue overview")}</h2>
            </div>
            <select value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="24h">{t("Last 24 hours")}</option><option value="7d">{t("Last 7 days")}</option><option value="2w">{t("Last 2 weeks")}</option><option value="month">{t("Last month")}</option><option value="year">{t("Last year")}</option>
            </select>
          </div>
          <div className="revenue-total">
            <strong>$ {Math.round(analytics?.revenue ?? 0).toLocaleString()}</strong>
            <span>
              <Icon name="trend" size={14} /> {t(connected ? "Live" : "Reconnecting…")}
            </span>
            <small>{t("from the selected period")}</small>
          </div>
          <div className="chart">
            <div className="y-labels">
              {axisLabels.map((value) => <span key={value}>{value.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>)}
            </div>
            <svg viewBox="0 0 620 190" preserveAspectRatio="none">
              <defs>
                <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--primary)" stopOpacity=".3" />
                  <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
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
              <p className="eyebrow">{t("TODAY")}</p>
              <h2>{t("Order status")}</h2>
            </div>
            <button onClick={() => setPage("Orders")}>
              <Icon name="arrow" size={17} />
            </button>
          </div>
          <div className="donut-wrap">
            <div className="donut" style={{ background: `conic-gradient(var(--primary) 0 ${completedEnd}%, #dfb093 ${completedEnd}% ${preparingEnd}%, #6b8eb4 ${preparingEnd}% ${readyEnd}%, #849c7c ${readyEnd}% ${confirmedEnd}%, #d9ad55 ${confirmedEnd}% ${pendingEnd}%, #d8ccca ${pendingEnd}%)` }}>
              <span>
                <strong>{analytics?.total_orders ?? 0}</strong>
                <small>{t("Total")}</small>
              </span>
            </div>
            <div className="donut-legend">
              <p>
                <i className="rose"></i>
                <span>{t("Completed")}</span>
                <b>{status.completed ?? 0}</b>
              </p>
              <p>
                <i className="peach"></i>
                <span>{t("Preparing")}</span>
                <b>{status.preparing ?? 0}</b>
              </p>
              <p>
                <i className="blue"></i>
                <span>{t("Ready")}</span>
                <b>{status.ready ?? 0}</b>
              </p>
              <p>
                <i style={{background:"#849c7c"}}></i><span>{t("Confirmed")}</span><b>{status.confirmed ?? 0}</b>
              </p>
              <p>
                <i className="gold"></i>
                <span>{t("Needs acceptance")}</span>
                <b>{status.sent ?? 0}</b>
              </p>
              <p>
                <i className="gray"></i>
                <span>{t("Cancelled")}</span>
                <b>{status.cancelled ?? 0}</b>
              </p>
            </div>
          </div>
        </article>
      </section>
      <section className="panel recent-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("LIVE ORDERS")}</p>
            <h2>{t("Recent orders")}</h2>
          </div>
          <button className="text-button" onClick={() => setPage("Orders")}>
            {t("View all")} <Icon name="arrow" size={15} />
          </button>
        </div>
        <OrderTable orders={orders.slice(0, 4)} menuItems={menuItems} onSelect={onSelect} />
      </section>
    </div>
  );
}

function Status({ value }: { value: string }) {
  const t = useText();
  return (
    <span className={`status ${value.toLowerCase()}`}>
      <i></i>
      {t(value)}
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
  const t = useText();
  const menuName = useMenuName(menuItems);
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>{t("Order")}</th>
            <th>{t("Table")}</th>
            <th>{t("Customer")}</th>
            <th>{t("Items")}</th>
            <th>{t("Status")}</th>
            <th>{t("Total")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {!list.length && <tr><td colSpan={7}>{t("No orders yet")}</td></tr>}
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
              <td className="muted-cell">{o.orderItems.map(line => menuName(line.name) + " × " + line.quantity).join(", ")}</td>
              <td>
                <Status value={o.status} />
              </td>
              <td>
                  <b>$ {Math.round(o.total || o.orderItems.reduce((sum, item) => sum + (menuItems.find((menu) => menu.name.toLowerCase() === item.name.toLowerCase())?.price || 0) * item.quantity, 0))}</b>
              </td>
              <td>
                <button aria-label={t("ORDER DETAILS")} onClick={event => {event.stopPropagation(); onSelect(o)}}>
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
  day, onDayChange, loading, failed, onRetry,
  orders: list,
  menuItems,
  onSelect,
  onNewOrder,
}: {
  orders: Order[];
  menuItems: MenuItem[];
  onSelect: (o: Order) => void;
  onNewOrder: () => void;
  day: string;
  onDayChange: (value: string) => void;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useText();
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const filtered = list.filter(order => (filter === "All" || filter === order.status) &&
    [order.id, order.customer, order.table, order.items].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="page-content">
      <div className="page-toolbar orders-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder={t("Search order, customer or table...")} />
        </label>
        <DatePicker label={t("Order date")} value={day} onChange={onDayChange} />
        <button className="primary-small" onClick={onNewOrder}>{t("+ New order")}</button>
      </div>
      <div className="order-filter-tabs">
        {["All", "Sent", "Confirmed", "Preparing", "Ready", "Completed", "Cancelled"].map(
          (x) => (
            <button className={filter === x ? "active" : ""} onClick={() => setFilter(x)} key={x}>
              {t(x)}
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
        {failed ? <p role="alert">{t("Could not load orders.")} <button onClick={onRetry}>{t("Try again")}</button></p>
          : loading ? <p role="status">{t("Loading orders")}</p>
          : <OrderTable orders={filtered} menuItems={menuItems} onSelect={onSelect} />}
      </section>
    </div>
  );
}

function AdminNewOrderModal({
  customerCode, setCustomerCode, customerPhone, setCustomerPhone, orderError,
  creating,
  table,
  tables,
  setTable,
  menuItems,
  draftItems,
  setDraftItems,
  onClose,
  onCreate,
}: {
  customerPhone: string;
  setCustomerPhone: (phone: string) => void;
  orderError: string;
  customerCode: string;
  setCustomerCode: (code: string) => void;
  table: string;
  tables: number[];
  setTable: (value: string) => void;
  menuItems: MenuItem[];
  draftItems: AdminDraftItem[];
  setDraftItems: Dispatch<React.SetStateAction<AdminDraftItem[]>>;
  onClose: () => void;
  creating: boolean;
  onCreate: () => void;
}) {
  const t = useText();
  const menuName = useMenuName(menuItems);
  const [menuSearch, setMenuSearch] = useState("");
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [customizationDraft, setCustomizationDraft] = useState<string[]>([]);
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
  const updateItem = (target: AdminDraftItem, update: (item: AdminDraftItem) => AdminDraftItem) => setDraftItems((current) => current.map((entry) => entry === target ? update(entry) : entry));
  return (
    <div className="modal-layer" onMouseDown={onClose}>
      <div className="admin-new-order-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer-head">
          <div><p className="eyebrow">{t("NEW ORDER")}</p><h2>{t("Create order")}</h2></div>
          <button onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="order-recipient">
          <label className="admin-table-field">
            <span>{t("Table")}</span>
            <select value={table} disabled={creating} onChange={event => setTable(event.target.value)}>
              {tables.map(n => <option key={n} value={n}>{t("Table")} {n}</option>)}
            </select>
          </label>
          <label className="admin-table-field">
            <span>{t("Registered phone (optional)")}</span>
            <input type="tel" autoComplete="off" maxLength={30} dir="ltr" value={customerPhone}
              disabled={creating || Boolean(customerCode)} onChange={event => setCustomerPhone(event.target.value)} />
          </label>
          <span>{t("or")}</span>
          <label className="admin-table-field">
            <span>{t("Customer code (optional)")}</span>
            <input maxLength={8} dir="ltr" value={customerCode} disabled={creating || Boolean(customerPhone.trim())}
              onChange={event => setCustomerCode(event.target.value.trim())} />
          </label>
        </div>
        <p className="recipient-help">{t("Enter a phone number or guest code for an in-app Ready alert. Leave both blank for a table-only order.")}</p>
        {orderError && <p role="alert" className="recipient-error">{t(orderError)}</p>}
        <div className="admin-new-order-layout">
          <section>
            <h3>{t("Available menu")}</h3>
            <input className="admin-order-menu-search" value={menuSearch} onChange={(event) => setMenuSearch(event.target.value)} placeholder={t("Search available food...")} />
            <div className="admin-order-food-grid">
              {menuItems.filter((item) => item.available && `${item.name} ${item.nameAr} ${item.category}`.toLowerCase().includes(menuSearch.toLowerCase())).map((item) => (
                <button className="admin-order-food-card" key={item.id} onClick={() => { setCustomizingItem(item); setCustomizationDraft((item.customizations || []).flatMap(group => group.options.filter(option => option.default).map(option => group.name + ": " + option.name))); }}>
                  <img src={item.image} alt="" />
                  <strong>{menuName(item.name)}</strong>
                  <small>$ {item.price.toFixed(2)}</small>
                  <span>{t("Add")}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="admin-order-cart">
            <h3>{t("Order items")}</h3>
            {!draftItems.length && <p className="admin-empty-order">{t("Select food from the menu.")}</p>}
            {draftItems.map((entry) => (
              <div className="admin-draft-item" key={JSON.stringify([entry.item.id, entry.customizations])}>
                <img src={entry.item.image} alt="" />
                <div><strong>{menuName(entry.item.name)}</strong><small>{entry.customizations.join(', ')}</small><small>$ {(entry.item.price * entry.quantity).toFixed(2)}</small></div>
                <div className="admin-draft-quantity"><button onClick={() => updateItem(entry, (value) => ({ ...value, quantity: Math.max(1, value.quantity - 1) }))}>−</button><b>{entry.quantity}</b><button onClick={() => updateItem(entry, (value) => ({ ...value, quantity: Math.min(100, value.quantity + 1) }))}>+</button></div>
                <button className="admin-remove-draft" onClick={() => setDraftItems((current) => current.filter((value) => value !== entry))}>{t("Remove")}</button>
              </div>
            ))}
            <b>{t("Total")} $ {draftItems.reduce((sum, line) => sum + line.quantity * line.item.price, 0).toFixed(2)}</b>
            <button className="primary-btn" disabled={creating || !draftItems.length || !table.trim()} onClick={onCreate}>{t("Create order")}</button>
          </section>
        </div>
        {customizingItem && (
          <div className="admin-customization-layer" onMouseDown={() => setCustomizingItem(null)}>
            <div className="admin-customization-modal" onMouseDown={(event) => event.stopPropagation()}>
              <img src={customizingItem.image} alt="" />
              <div><p className="eyebrow">{t("CUSTOMIZE ITEM")}</p><h3>{menuName(customizingItem.name)}</h3></div>
              {(customizingItem.customizations || []).length === 0 ? <p className="admin-empty-order">{t("This item has no customization options.")}</p> : (customizingItem.customizations || []).map((group) => (
                <div className="admin-customization-options" key={group.id}><small>{t(group.name)}</small>{group.options.map((option) => { const label = `${group.name}: ${option.name}`; return <button className={customizationDraft.includes(label) ? "active" : ""} key={option.id} onClick={() => setCustomizationDraft((current) => current.includes(label) ? current.filter((item) => item !== label) : [...current.filter(value => group.maxSelections !== 1 || !value.startsWith(group.name + ": ")), label])}>{t(option.name)}</button>; })}</div>
              ))}
              <div className="admin-customization-actions"><button onClick={() => setCustomizingItem(null)}>{t("Cancel")}</button><button className="primary-small" disabled={customizingItem.customizations?.some(group => {
                const count = customizationDraft.filter(value => value.startsWith(group.name + ": ")).length;
                return count < Math.max(group.required ? 1 : 0, group.minSelections || 0) || (group.maxSelections != null && count > group.maxSelections);
              })} onClick={confirmCustomization}>{t("Add to order")}</button></div>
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
  const t = useText();
  const lang = useContext(Language);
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
          <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder={t("Search menu items...")} />
        </label>
        <select className="menu-category-filter" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
          {categories.map((itemCategory) => <option key={itemCategory} value={itemCategory}>{categoryLabel(itemCategory, lang)}</option>)}
        </select>
        <button className="primary-small" onClick={onAdd}>
          {t("+ Add item")}
        </button>
      </div>
      <div className="menu-admin-grid">
        {visibleItems.map((item) => (
          <article key={item.id}>
            <img src={item.image} />
            <div className="admin-food-info">
              <span className="food-tag">{categoryLabel(item.category, lang)}</span>

              <h3>{lang === "ar" ? item.nameAr : item.name}</h3>
              <p>{lang === "ar" ? item.name : item.nameAr}</p>
              <strong>$ {Math.round(item.price)}</strong>
              <div className="availability">
                <span
                  className={item.available ? "on" : ""}
                  onClick={() => item.backendId && void updateMenuItem(item.backendId, { available: !item.available })
                    .then(() => setItems(all => all.map(x => x.id === item.id ? {...x, available: !item.available} : x)))
                    .catch(() => window.alert(t("Unable to save this menu item.")))}
                >
                  <i></i>
                </span>
                <small>{t(item.available ? "Available" : "Unavailable")}</small>
                <button onClick={() => onEdit(item)}>
                  <Icon name="edit" size={15} /> {t("Edit")}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      <div className="admin-pagination">
        <span>{filteredItems.length} {t("items")}</span>
        <button disabled={page === 1} onClick={() => setPage((current) => current - 1)}>{t("Previous")}</button>
        <b>{page} / {pageCount}</b>
        <button disabled={page === pageCount} onClick={() => setPage((current) => current + 1)}>{t("Next")}</button>
      </div>
    </div>
  );
}
function customerUrl(token: string) {
  const configuredUrl = import.meta.env.VITE_CUSTOMER_URL as string | undefined;
  const baseUrl = configuredUrl || (
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
      ? `${window.location.protocol}//${window.location.hostname}:5173`
      : window.location.origin
  );
  return `${baseUrl.replace(/\/$/, "")}/#qr=${encodeURIComponent(token)}`;
}

function TableQrCard({ table_number: table, token }: DiningTable) {
  const t = useText();
  const [src, setSrc] = useState("");
  const url = customerUrl(token);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#482536", light: "#ffffff" },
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
    printWindow.document.write(`<!doctype html><title>Table ${table} QR code</title><style>body{font-family:Arial;text-align:center;padding:32px}img{width:320px;max-width:100%}</style><h1>Table ${table}</h1><img src="${src}" alt="QR code for table ${table}">`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.onafterprint = () => printWindow.close();
    printWindow.print();
  };

  return (
    <article >
      <div className="qr-card-head">
        <span>{t("Table")}</span>
        <b>{String(table).padStart(2, "0")}</b>
      </div>
      <div className="qr-code">
        {src ? <img src={src} alt={`QR code for table ${table}`} /> : <span>{t("Generating…")}</span>}
      </div>

      <div>
        <button onClick={download} disabled={!src}>
          <Icon name="download" size={15} /> {t("Download")}
        </button>
        <button onClick={print} disabled={!src}>{t("Print")}</button>
      </div>
    </article>
  );
}

function QrPage({ tables, busy, failed, onAdd, onRetry }: {
  tables: DiningTable[];
  busy: boolean;
  failed: string;
  onAdd: () => void;
  onRetry: () => void;
}) {
  const t = useText();
  return (
    <div className="page-content">
      <div className="page-toolbar qr-toolbar">
        <div>
          <p>{tables.length} {t("dining tables")}</p>
          <small>{t("Each table has a unique ordering link")}</small>
        </div>
        <button className="primary-small" disabled={busy || Boolean(failed)} onClick={onAdd}>{t("+ Add table")}</button>
      </div>
      {failed && <p role="alert">{t(failed)} <button onClick={onRetry}>{t("Try again")}</button></p>}
      {!busy && !failed && !tables.length && <p>{t("Add a table to generate its QR code.")}</p>}
      <div className="qr-grid">
        {tables.map((table) => <TableQrCard key={table.table_number} {...table} />)}
      </div>
    </div>
  );
}
