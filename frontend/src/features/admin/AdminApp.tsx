import { useEffect, useState } from "react";
import type { Dispatch } from "react";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/Icon";
import { Logo, UtilityButtons } from "../../components/Brand";
import type { Lang } from "../../components/Brand";
import type { Customer, Order } from "../../types/admin";
import type { MenuItem } from "../../types/menu";

const adminNav = [
  ["home", "Overview"],
  ["orders", "Orders"],
  ["menu", "Menu"],
  ["qr", "QR & tables"],
  ["users", "Customers"],
] as [IconName, string][];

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
            <span>?</span>
            {notice}
          </div>
        )}
        {page === "Overview" && <Dashboard setPage={setPage} menuItems={menuItems} orders={orderList} />}
        {page === "Orders" && <OrdersPage orders={orderList} onSelect={setSelectedOrder} />}
        {page === "Menu" && (
          <MenuPage items={menuList} setItems={setMenuList} onEdit={setItemEditor} />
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
              <div>
                <img src={menuItems[0].image} />
                <span>
                  <b>Rose Harissa Salmon</b>
                  <small>Medium spice ? No onions</small>
                </span>
                <strong>? 2</strong>
              </div>
              <div>
                <img src={menuItems[4].image} />
                <span>
                  <b>Celia Citrus Fizz</b>
                  <small>Less ice</small>
                </span>
                <strong>? 1</strong>
              </div>
            </div>
            <label className="notes">
              <span>Special instructions</span>
              <p>?Please serve the drinks first. One guest has a mild nut allergy.?</p>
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
                <span>Price ($)</span>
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
}: {
  items: MenuItem[];
  setItems: Dispatch<React.SetStateAction<MenuItem[]>>;
  onEdit: (i: MenuItem) => void;
}) {
  return (
    <div className="page-content">
      <div className="page-toolbar">
        <label className="admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search menu items..." />
        </label>
        <button className="filter-button">= Categories</button>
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


