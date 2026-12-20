import { arabicDish } from "../menuArabic";
import type { MenuCustomization, MenuItem } from "../types/menu";

export const API_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

// Uvicorn can refuse connections while the startup model is warming up.
export async function checkModelReady(signal: AbortSignal): Promise<boolean> {
  const response = await fetch(API_URL + "/health", { signal, cache: "no-store" });
  if (!response.ok) return false;
  const health = await response.json();
  return health.model_ready === true;
}

export function getOrderWebSocketUrl(path: string): string {
  const url = new URL(`${API_URL}${path}`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export const tableToken = new URLSearchParams(location.hash.slice(1)).get("qr") || "";
export type DiningTable = { table_number: number; token: string };
export const openTable = () => request<{ table_number: number }>("/api/tables/open", { method: "POST" });
export const listTables = () => request<DiningTable[]>("/api/tables");
export const addTable = () => request<DiningTable>("/api/tables", { method: "POST" });

export let adminToken = "";
export async function unlock(pin: string) {
  const result = await request<{ token: string }>("/api/orders/login", { method: "POST", body: JSON.stringify({ pin }) });
  adminToken = result.token;
}

type BackendMenuItem = {
  name_ar?: string;
  description_ar?: string;
  available?: boolean;
  id?: string;
  slug?: string;
  name?: string;
  category?: string;
  description?: string;
  price?: number | string;
  calories?: number | string;
  image?: string;
  ingredients?: unknown;
  tags?: unknown;
  customizations?: unknown;
  popular?: boolean;
  price_estimation_method?: string;
  calories_estimation_method?: string;
  updated_at?: string;
};

const inFlightGets = new Map<string, Promise<unknown>>();

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const method = (init?.method || "GET").toUpperCase();
  const key = `${method}:${path}`;
  const deduplicate = method === "GET" && !path.includes("/orders");
  if (deduplicate) {
    const existing = inFlightGets.get(key);
    if (existing) return existing as Promise<T>;
  }
  const pending = (async () => {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(adminToken ? { Authorization: "Bearer " + adminToken } : tableToken ? { "X-Table-Token": tableToken } : {}) },
    ...init,
  });
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json() as { detail?: string };
      detail = typeof body.detail === "string" ? body.detail : "";
    } catch {
      // Keep the status-based fallback for non-JSON server errors.
    }
    throw new Error(detail || `API request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
  })();
  if (deduplicate) {
    inFlightGets.set(key, pending);
    void pending.finally(() => {
      if (inFlightGets.get(key) === pending) inFlightGets.delete(key);
    }).catch(() => undefined);
  }
  return pending;
};

function mapMenuItem(item: BackendMenuItem, index: number): MenuItem {
  const arabic = arabicDish(item.name || "");
  return {
    id: stableMenuId(item.id || item.name || String(index)),
    backendId: item.id,
    name: item.name || "Menu item",
    nameAr: item.name_ar || arabic?.[0] || item.name || "Menu item",
    description: item.description || "",
    descriptionAr: item.description_ar || arabic?.[1] || item.description || "",
    price: Number(item.price || 0),
    calories: Number(item.calories || 0),
    category: item.category || "Other",
    image: item.image || "/assets/celia-salmon.png",
    ingredients: Array.isArray(item.ingredients) ? item.ingredients.map(String) : [],
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    customizations: normalizeCustomizations(item.customizations),
    popular: Boolean(item.popular),
    available: item.available !== false,
    rating: item.popular ? 4.9 : 4.5,
    time: "15 min",
  };
}

export async function getMenu(): Promise<MenuItem[]> {
  const rows = await request<BackendMenuItem[]>("/api/menu/items");
  return rows.map(mapMenuItem);
}

export function applyMenuEvent(items: MenuItem[], event: { action?: string; item?: BackendMenuItem }): MenuItem[] {
  const row = event.item;
  if (!row?.id) return items;
  const existing = items.findIndex((item) => item.backendId === row.id);
  if (event.action === "deleted") return existing < 0 ? items : items.filter((item) => item.backendId !== row.id);
  const mapped = mapMenuItem(row, items.length);
  if (existing < 0) return [...items, mapped];
  return items.map((item, index) => index === existing ? mapped : item);
}

export async function getFavorites(userId: string): Promise<string[]> {
  return request<string[]>(`/api/favorites/${encodeURIComponent(userId)}`);
}

export function restoreCustomer(token: string) {
  return request<CustomerProfile | null>("/api/customers/session", { method: "POST", body: JSON.stringify({ token }) });
}
export function signOutCustomer(token: string) {
  return request<void>("/api/customers/signout", { method: "POST", body: JSON.stringify({ token }) });
}
export type CustomerProfile = { token: string; id: string; name: string; phone: string };
export async function signUpCustomer(payload: { name: string; phone: string; birth_date: string }): Promise<CustomerProfile> {
  return request<CustomerProfile>("/api/customers/signup", { method: "POST", body: JSON.stringify(payload) });
}
export async function signInCustomer(payload: { phone: string; birth_date: string }): Promise<CustomerProfile> {
  return request<CustomerProfile>("/api/customers/signin", { method: "POST", body: JSON.stringify(payload) });
}
export async function addFavorite(userId: string, menuItemId: string): Promise<void> {
  await request(`/api/favorites/${encodeURIComponent(userId)}/${encodeURIComponent(menuItemId)}`, { method: "PUT" });
}
export async function removeFavorite(userId: string, menuItemId: string): Promise<void> {
  await request(`/api/favorites/${encodeURIComponent(userId)}/${encodeURIComponent(menuItemId)}`, { method: "DELETE" });
}

function stableMenuId(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) | 0;
  return Math.abs(hash) || 1;
}

export type MenuItemPayload = Omit<BackendMenuItem, "id" | "slug"> & { name: string; category: string };
export async function createMenuItem(item: MenuItemPayload): Promise<BackendMenuItem> {
  return request<BackendMenuItem>("/api/menu/items", { method: "POST", body: JSON.stringify(item) });
}
export async function updateMenuItem(itemId: string, item: Partial<MenuItemPayload>): Promise<BackendMenuItem> {
  return request<BackendMenuItem>(`/api/menu/items/${encodeURIComponent(itemId)}`, { method: "PATCH", body: JSON.stringify(item) });
}
export async function removeMenuItem(itemId: string): Promise<void> {
  await request<unknown>(`/api/menu/items/${encodeURIComponent(itemId)}`, { method: "DELETE" });
}

function normalizeCustomizations(value: unknown): MenuCustomization[] {
  if (!Array.isArray(value)) return [];
  return value.filter((group): group is Record<string, unknown> => Boolean(group && typeof group === "object")).map((group, groupIndex) => {
    const options = Array.isArray(group.options) ? group.options : [];
    return {
      id: String(group.id ?? `customization-${groupIndex}`),
      name: String(group.name ?? "Options"),
      required: Boolean(group.required),
      minSelections: Number(group.minSelections ?? group.min_selections ?? 0),
      maxSelections:
        group.maxSelections == null && group.max_selections == null
          ? null
          : Number(group.maxSelections ?? group.max_selections),
      options: options
        .filter((option): option is Record<string, unknown> => Boolean(option && typeof option === "object"))
        .map((option, optionIndex) => ({
          id: String(option.id ?? `${groupIndex}-${optionIndex}`),
          name: String(option.name ?? "Option"),
          default: Boolean(option.default),
          priceDelta: Number(option.priceDelta ?? option.price_delta ?? 0),
        })),
    };
  });
}

export async function askLily(payload: {
  user_id: string;
  message: string;
  session_id: string;
}): Promise<{
  answer: string;
  recommendations: BackendMenuItem[];
  order_status: string;
  order_items: { name: string; quantity: number; customizations: string[]; menu_item_id?: string }[];
  order_id?: string | null;
}> {
  return request<{
    answer: string;
    recommendations: BackendMenuItem[];
    order_status: string;
    order_items: { name: string; quantity: number; customizations: string[]; menu_item_id?: string }[];
    order_id?: string | null;
  }>("/api/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type CustomerOrderItem = { id?: number; name: string; quantity: number; customizations: string[] };
export type CustomerOrder = { estimated_minutes?: number; table_number?: number; id: string; user_id: string; status: string; submitted_at: string; order_items: CustomerOrderItem[] };

export async function getOrderHistory(userId: string): Promise<CustomerOrder[]> {
  return request<CustomerOrder[]>(`/api/orders/${encodeURIComponent(userId)}/history`);
}
export async function getOrdersForDay(day: string): Promise<CustomerOrder[]> {
  // Local midnight to local midnight also covers 23- and 25-hour days.
  const start = new Date(day + "T00:00:00");
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const range = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
  return request<CustomerOrder[]>("/api/orders?" + range);
}
export async function createAdminOrder(table: number, items: CustomerOrderItem[], customerCode: string, customerPhone: string): Promise<CustomerOrder> {
  return request<CustomerOrder>("/api/orders/admin", { method: "POST", body: JSON.stringify({ table_number: table, customer_code: customerCode.trim(), customer_phone: customerPhone.trim(), items }) });
}

export type AdminAnalytics = {
  period: string;
  total_orders: number;
  revenue: number;
  status_counts: Record<string, number>;
  series: { label: string; value: number }[];
};
export async function getAdminAnalytics(period: string): Promise<AdminAnalytics> {
  return request<AdminAnalytics>(`/api/orders/analytics?period=${encodeURIComponent(period)}`);
}
export async function updateOrderStatus(orderId: string, status: string, estimated_minutes?: number): Promise<CustomerOrder> {
  return request<CustomerOrder>(`/api/orders/${encodeURIComponent(orderId)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, estimated_minutes }),
  });
}
export async function adminUpdateOrderItems(orderId: string, items: CustomerOrderItem[]): Promise<CustomerOrder> {
  return request<CustomerOrder>(`/api/orders/${encodeURIComponent(orderId)}/items`, {
    method: "PATCH",
    body: JSON.stringify(items),
  });
}
export async function updateOrder(userId: string, orderId: string, items: CustomerOrderItem[]): Promise<CustomerOrder> {
  return request<CustomerOrder>(`/api/orders/${encodeURIComponent(userId)}/${encodeURIComponent(orderId)}`, { method: "PATCH", body: JSON.stringify(items) });
}
export async function cancelOrder(userId: string, orderId: string): Promise<void> {
  await request<unknown>(`/api/orders/${encodeURIComponent(userId)}/${encodeURIComponent(orderId)}`, { method: "DELETE" });
}
export async function submitOrder(userId: string, sessionId: string, items: CustomerOrderItem[]) {
  return request<{ order_id?: string }>(`/api/orders/${encodeURIComponent(userId)}/submit?session_id=${encodeURIComponent(sessionId)}`, { method: "POST", body: JSON.stringify(items) });
}
