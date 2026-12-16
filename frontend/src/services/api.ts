import type { MenuCustomization, MenuItem } from "../types/menu";

const API_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

type BackendMenuItem = {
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
  const rows = await request<BackendMenuItem[]>("/api/menu/items");
  return rows.map((item, index) => ({
    id: index + 1,
    name: item.name || "Menu item",
    nameAr: item.name || "Menu item",
    description: item.description || "",
    descriptionAr: item.description || "",
    price: Number(item.price || 0),
    calories: Number(item.calories || 0),
    category: item.category || "Other",
    image: item.image || "/assets/celia-salmon.png",
    ingredients: Array.isArray(item.ingredients) ? item.ingredients.map(String) : [],
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    customizations: normalizeCustomizations(item.customizations),
    popular: Boolean(item.popular),
    available: true,
    rating: item.popular ? 4.9 : 4.5,
    time: "15 min",
  }));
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
}): Promise<{ answer: string; recommendations: BackendMenuItem[] }> {
  return request<{ answer: string; recommendations: BackendMenuItem[] }>("/api/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
