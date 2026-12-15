import type { MenuItem } from "../data/mockData";

const API_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

type BackendMenuItem = {
  name?: string;
  category?: string;
  description?: string;
  price?: number | string;
  image?: string;
  tags?: unknown;
  popular?: boolean;
};

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!response.ok) {
    throw new Error(`API request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
};

export async function getMenu(): Promise<MenuItem[]> {
  const rows = await request<BackendMenuItem[]>("/api/menu");
  return rows.map((item, index) => ({
    id: index + 1,
    name: item.name || "Menu item",
    nameAr: item.name || "Menu item",
    description: item.description || "",
    descriptionAr: item.description || "",
    price: Number(item.price || 0),
    category: item.category || "Other",
    image: item.image || "/assets/celia-salmon.png",
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    available: true,
    rating: item.popular ? 4.9 : 4.5,
    time: "15 min",
  }));
}

export async function askLily(payload: {
  user_id: string;
  message: string;
  session_id: string;
}): Promise<{ answer: string }> {
  return request<{ answer: string }>("/api/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
