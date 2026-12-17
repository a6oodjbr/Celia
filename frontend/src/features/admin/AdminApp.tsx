import { useEffect, useState } from "react";
import type { Dispatch } from "react";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { Customer, Order } from "../../types/admin";
import type { MenuItem } from "../../types/menu";
import { adminUpdateOrderItems, createMenuItem, getAllOrders, getMenu, getOrderWebSocketUrl, removeMenuItem, updateMenuItem, updateOrderStatus, type CustomerOrder, type MenuItemPayload } from "../../services/api";
import QRCode from "qrcode";

const adminNav = [
  ["home", "Overview"],
  ["orders", "Orders"],
  ["menu", "Menu"],
  ["qr", "QR & tables"],
  ["users", "Customers"],
] as [IconName, string][];

function mapAdminOrder(order: CustomerOrder): Order {
  return {
    id: order.id,
    table: Number(order.user_id.match(/table-(\d+)/)?.[1] || 0),
    customer: order.user_id,
    phone: "—",
    items: order.order_items.map((item) => `${item.name} × ${item.quantity}`).join(", "),
    total: 0,
    status: order.status === "submitted" ? "Confirmed" : order.status.charAt(0).toUpperCase() + order.status.slice(1),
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
  const [orderList, setOrderList] = useState<Order[]>([]);
  const customerList: Customer[] = [];
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [menuList, setMenuList] = useState(menuItems);
  const [itemEditor, setItemEditor] = useState<MenuItem | null>(null);
  const [notice, setNotice] = useState("");
  const [editingOrder, setEditingOrder] = useState(false);
  const [editingOrderItems, setEditingOrderItems] = useState<Order["orderItems"]>([]);
  const [menuDraft, setMenuDraft] = useState<MenuItem | null>(null);
  useEffect(() => setMenuList(menuItems), [menuItems]);
  useEffect(() => setMenuDraft(itemEditor), [itemEditor]);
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
      total: 0,
      status: order.status === "submitted" ? "Confirmed" : order.status.charAt(0).toUpperCase() + order.status.slice(1),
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
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(getOrderWebSocketUrl("/api/orders/ws/admin"));
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { type?: string; order?: CustomerOrder };
          if (message.type !== "order.updated" || !message.order) return;
          const mapped = mapAdminOrder(message.order);
          setOrderList((list) => [mapped, ...list.filter((order) => order.id !== mapped.id)]);
          setSelectedOrder((current) => current?.id === mapped.id ? mapped : current);
        } catch (error) {
          console.error("Invalid order realtime event", error);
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
  const updateStatus = async (id: string, status: string) => {
    try {
      const updated = await updateOrderStatus(id, status === "Confirmed" ? "submitted" : status.toLowerCase());
      const nextStatus = updated.status === "submitted" ? "Confirmed" : updated.status.charAt(0).toUpperCase() + updated.status.slice(1);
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
      const mapped = mapAdminOrder(updated);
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
    if (!menuDraft || !menuDraft.name.trim()) return;
    const payload: MenuItemPayload = {
      name: menuDraft.name.trim(),
      category: menuDraft.category,
      description: menuDraft.description,
      price: menuDraft.price,
      calories: menuDraft.calories || 0,
      image: menuDraft.image,
      ingredients: menuDraft.ingredients || [],
      tags: menuDraft.tags || [],
      popular: Boolean(menuDraft.popular),
      customizations: menuDraft.customizations || [],
    };
    try {
      if (menuDraft.backendId) await updateMenuItem(menuDraft.backendId, payload);
      else await createMenuItem(payload);
      setMenuList(await getMenu());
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
      setMenuList(await getMenu());
      setItemEditor(null);
      setNotice("Menu item removed and hidden from customers.");
      setTimeout(() => setNotice(""), 2500);
    } catch (error) {
      console.error(error);
      setNotice("Unable to remove this menu item.");
    }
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
        {page === "Overview" && <Dashboard setPage={setPage} menuItems={menuItems} orders={orderList} />}
        {page === "Orders" && <OrdersPage orders={orderList} onSelect={setSelectedOrder} />}
        {page === "Menu" && (
          <MenuPage items={menuList} setItems={setMenuList} onEdit={setItemEditor} onAdd={() => setItemEditor(blankMenuItem())} />
        )}
        {page === "QR & tables" && <QrPage />}
        {page === "Customers" && <CustomersPage customers={customerList} />}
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
                {["Confirmed", "Preparing", "Ready", "Completed", "Cancelled"].map((s) => (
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
              <button className="danger" onClick={() => void updateStatus(selectedOrder.id, "Cancelled")}>
                <Icon name="trash" size={17} />
                Remove order
              </button>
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
            <img className="editor-image" src={menuDraft.image} />
            <div className="form-grid">
              <label>
                <span>English name</span>
                <input value={menuDraft.name} onChange={(event) => setMenuDraft({ ...menuDraft, name: event.target.value })} />
              </label>
              <label>
                <span>Arabic name</span>
                <input dir="rtl" value={menuDraft.nameAr} onChange={(event) => setMenuDraft({ ...menuDraft, nameAr: event.target.value })} />
              </label>
              <label className="wide">
                <span>Description</span>
                <textarea value={menuDraft.description} onChange={(event) => setMenuDraft({ ...menuDraft, description: event.target.value })} />
              </label>
              <label>
                <span>Price ($)</span>
                <input type="number" value={menuDraft.price} onChange={(event) => setMenuDraft({ ...menuDraft, price: Number(event.target.value) || 0 })} />
              </label>
              <label>
                <span>Category</span>
                <select value={menuDraft.category} onChange={(event) => setMenuDraft({ ...menuDraft, category: event.target.value })}>
                  <option>Mains</option>
                  <option>Starters</option>
                  <option>Desserts</option>
                </select>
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
}: {
  setPage: (p: string) => void;
  menuItems: MenuItem[];
  orders: Order[];
}) {
  const cards = [
    ["Total orders", "148", "+12.5%", "orders"],
    ["Pending", "06", "Needs attention", "clock"],
    ["Preparing", "12", "In the kitchen", "sparkle"],
    ["Revenue", "$ 18,420", "+8.2%", "trend"],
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
            <strong>$ 84,280</strong>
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
  orders: Order[];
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
                  <b>$ {Math.round(o.total)}</b>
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
  orders: Order[];
  onSelect: (o: Order) => void;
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
        <button className="filter-button">= Filters</button>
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
  onAdd,
}: {
  items: MenuItem[];
  setItems: Dispatch<React.SetStateAction<MenuItem[]>>;
  onEdit: (i: MenuItem) => void;
  onAdd: () => void;
}) {
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search menu items..." />
        </label>
        <button className="filter-button">= Categories</button>
        <button className="primary-small" onClick={onAdd}>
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

function QrPage() {
  const [tables, setTables] = useState(() => Array.from({ length: 12 }, (_, i) => i + 1));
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


