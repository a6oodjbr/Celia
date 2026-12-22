import assert from "node:assert/strict";
import test from "node:test";
import { recommendationMessage, matchesSuggestion } from "../src/features/customer/recommendations.ts";

const menu = ["Burger", "Tea"].map((name, id) => ({ name, id, available: true }));

test("cards follow message order, remove repeated names and retain cautions", () => {
  const answer = "Check with staff.\n- **Tea**\n- **Burger**\n- **Tea**";
  const result = recommendationMessage({ answer, recommendations: menu }, menu, "en");
  assert.equal(result.text, "Check with staff.");
  assert.deepEqual(result.dishes, [menu[1], menu[0]]);
});

test("a short message can accompany structured recommendations", () => {
  const result = recommendationMessage({ answer: "Try these", recommendations: [...menu, menu[0]] }, menu, "en");
  assert.deepEqual(result.dishes, menu);
});

test("filters use menu text and drink categories", () => {
  assert.equal(matchesSuggestion("burgers", "برغر", ""), true);
  assert.equal(matchesSuggestion("cheese", "Cheddar", ""), false);
  assert.equal(matchesSuggestion("drinks", "Tea", "Hot drinks"), true);
  assert.equal(matchesSuggestion("", "Cheddar", ""), true);
});
