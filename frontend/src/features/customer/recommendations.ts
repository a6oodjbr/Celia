import type { ChatResponse } from "../../dtos/api";
import type { MenuItem } from "../../dtos/menu";
import type { Lang } from "../../components/Brand";

export function recommendationMessage(response: ChatResponse, menu: MenuItem[], lang: Lang) {
  const matches = new Map<string, MenuItem>();
  for (const row of response.recommendations ?? []) {
    const name = row.name?.trim().toLowerCase();
    if (!name) continue;
    const item = menu.find(entry => row.id && entry.backendId === row.id)
      ?? menu.find(entry => entry.name.trim().toLowerCase() === name);
    if (item?.available) matches.set(name, item);
  }
  const dishes = new Set<MenuItem>();
  const message = response.answer.split("\n").filter(line => {
    const name = line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "").replaceAll("**", "").trim().toLowerCase();
    const item = matches.get(name);
    if (!item) return true;
    dishes.add(item);
    return false;
  }).join("\n").trim();
  // Keep unmatched text, including allergy warnings and unavailable items.
  return {
    text: message || (lang === "ar" ? "إليك اقتراحاتي" : "Here are my picks for you."),
    dishes: Array.from(dishes.size ? dishes : new Set(matches.values())),
  };
}

export function matchesSuggestion(filter: string, text: string, category: string) {
  switch (filter) {
    case "cheese": return !/cheese|جبن|mozzarella|cheddar|feta|parmesan/i.test(text);
    case "burgers": return /burger|برجر|برغر/i.test(text);
    case "drinks": return /drink|beverage|juice|coffee|مشروب|عصير/i.test(category);
    default: return true;
  }
}
