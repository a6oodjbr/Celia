import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { translate, chartLabel, categoryLabel, normalizeDigits } from "../src/language.ts";
import { arabicDish } from "../src/menuArabic.ts";
import { replyLocalizer } from "../src/features/customer/recommendations.ts";

test("static labels across both apps have Arabic translations", () => {
  const src = new URL("../src/", import.meta.url);
  for (const path of readdirSync(src, { recursive: true }).filter(p => p.endsWith(".tsx"))) {
    const source = readFileSync(new URL(path.replaceAll("\\", "/"), src), "utf8");
    for (const [, label] of source.matchAll(/\bt\("([^"]+)"\)/g)) {
      assert.match(translate(label, "ar"), /[ء-ي]/, path + " " + label);
      assert.equal(translate(label, "en"), label);
    }
  }
});

test("localized order details, phone numbers, dates and assistant replies", () => {
  assert.equal(translate("Size: Large", "ar"), "الحجم: كبير");
  assert.equal(translate("Guest note: keep separate", "ar"), "Guest note: keep separate");
  assert.equal(normalizeDigits("+٩٧٠۵۹"), "+97059");
  assert.match(chartLabel("02 Dec", "ar"), /[ء-ي]/);
  const localize = replyLocalizer([{ name: "Tea", nameAr: "شاي" }, { name: "Iced Tea", nameAr: "شاي مثلج" }], "ar");
  assert.equal(localize("طلبك: 2 × Iced Tea"), "طلبك: 2 × شاي مثلج");
  assert.equal(localize("Your tea"), "Your tea");
});

const menu = new URL("../../backend/data/main/menu.json", import.meta.url);
test("local menu names, summaries, categories, ingredients, tags and options", { skip: !existsSync(menu) }, () => {
  for (const item of JSON.parse(readFileSync(menu, "utf8"))) {
    const terms = [...item.ingredients, ...item.tags,
      ...item.customizations.flatMap(group => [group.name, ...group.options.map(option => option.name)])];
    for (const value of [...arabicDish(item.name), categoryLabel(item.category, "ar"),
      ...terms.map(term => translate(term, "ar"))]) {
      assert.match(value, /[ء-ي]/, item.name + " " + value);
    }
  }
});
