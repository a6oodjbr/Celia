import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import httpx
import groq

from src.services.chat.chatbot import Chatbot
from src.services.chat.prompts import (
    GENERATE_ANSWER_SYSTEM_PROMPT,
)


def _completion(content):
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
    )


def _query_json(query, filters=None, count=None):
    return json.dumps(
        {
            "formulated_query": query,
            "metadata_filters": filters or {},
            "k": count,
        }
    )


def _answer_json(answer, estimates=None):
    return json.dumps(
        {"answer": answer, "estimated_calories": estimates or []}
    )


def _chatbot(*responses, model="openai/gpt-oss-20b"):
    completions = Mock()
    completions.create.side_effect = responses
    client = SimpleNamespace(
        chat=SimpleNamespace(completions=completions)
    )
    return Chatbot(client=client, model=model), completions


class ArabicReplyTests(unittest.TestCase):
    def test_arabic_fallback_and_confirmation(self):
        query = "أريد طلب وجبتين"
        self.assertIn("عذرًا", Chatbot._answer_fallback(query))
        self.assertIn("الخيارات", Chatbot._recommendation_answer(query, ""))
        items = [{"quantity": 2, "name": "Burger", "customizations": []}]
        self.assertEqual(Chatbot._order_confirmation(items, query), "تم تأكيد طلبك: 2 × Burger.")
        self.assertIn("Your order", Chatbot._order_confirmation(items, "Order two burgers"))


class ChatbotQueryTests(unittest.TestCase):
    @patch("src.services.chat.chatbot.retrieve_menu")
    def test_unresolved_item_details_skip_lookup(self, retrieve):
        chatbot, _ = _chatbot()
        documents, note = chatbot._gather_documents(
            {"intent": "item_details", "referenced_items": []}
        )
        retrieve.assert_not_called()
        self.assertTrue(chatbot.last_retrieval_skipped)
        self.assertEqual(documents, [])
        self.assertIn("Ask which item", note)

    def test_planner_prompt_matches_required_nullable_filter_schema(self):
        metadata = {
            "category": None,
            "price": None,
            "min_price": None,
            "max_price": None,
            "min_calories": None,
            "max_calories": None,
            "popular": None,
            "tags": None,
        }
        chatbot, completions = _chatbot(_completion(_query_json("burgers", metadata)))

        chatbot.formulate_query("Show me burgers.")

        schema = completions.create.call_args.kwargs["response_format"][
            "json_schema"
        ]["schema"]
        filters_schema = schema["properties"]["metadata_filters"]
        self.assertEqual(filters_schema["required"], list(metadata))
        prompt = completions.create.call_args.kwargs["messages"][0]["content"]
        self.assertIn("Always include all eight schema fields", prompt)
        self.assertIn('"tags":null', prompt)

    def test_explicit_filters_and_result_count_are_validated(self):
        chatbot, completions = _chatbot(
            _completion(
                _query_json(
                    "spicy burgers under $15",
                    {"category": "burgers", "max_price": 15, "tags": ["spicy"]},
                    5,
                )
            )
        )

        result = chatbot.formulate_query("Show me 5 spicy burgers under $15.")

        self.assertEqual(result["formulated_query"], "spicy burgers under $15")
        self.assertEqual(result["metadata_filters"]["max_price"], 15)
        self.assertEqual(result["metadata_filters"]["category"], "burgers")
        self.assertEqual(result["k"], 5)
        request = completions.create.call_args.kwargs
        self.assertEqual(request["response_format"]["type"], "json_schema")
        self.assertTrue(request["response_format"]["json_schema"]["strict"])

    def test_negation_remains_in_semantic_query_without_invented_filter(self):
        chatbot, _ = _chatbot(_completion(_query_json("burgers without cheese")))

        result = chatbot.formulate_query("I need burgers without cheese.")

        self.assertIn("without cheese", result["formulated_query"])
        self.assertEqual(result["metadata_filters"], {})

    def test_ingredient_does_not_become_a_category_filter(self):
        chatbot, _ = _chatbot(_completion(_query_json("menu items with mushrooms")))

        result = chatbot.formulate_query("Is there anything with mushrooms?")

        self.assertEqual(result["formulated_query"], "menu items with mushrooms")
        self.assertEqual(result["metadata_filters"], {})

    def test_history_includes_both_speakers_and_ranked_item_names(self):
        chatbot, completions = _chatbot(
            _completion(_query_json("Mushroom Swiss Burger"))
        )
        chatbot.history.add(
            "Is there anything with mushrooms?",
            "Mushroom Swiss Burger is one option.",
            ("Mushroom Swiss Burger", "Portobello Melt"),
        )

        chatbot.formulate_query("Tell me about the burger one.")

        prompt = completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn("User: Is there anything with mushrooms?", prompt)
        self.assertIn("Assistant: Mushroom Swiss Burger is one option.", prompt)
        self.assertIn("1. Mushroom Swiss Burger", prompt)
        self.assertIn("2. Portobello Melt", prompt)
        self.assertIn("Mushroom Swiss Burger", _query_json("Mushroom Swiss Burger"))

    def test_follow_up_can_resolve_referenced_item(self):
        chatbot, _ = _chatbot(_completion(_query_json("Mushroom Swiss Burger cheese")))
        chatbot.history.add(
            "Tell me about the burger one.",
            "Mushroom Swiss Burger has Swiss cheese.",
            ("Mushroom Swiss Burger",),
        )

        result = chatbot.formulate_query("Does it contain cheese?")

        self.assertEqual(
            result["formulated_query"], "Mushroom Swiss Burger cheese"
        )

    def test_second_recommendation_is_available_to_query_context(self):
        chatbot, completions = _chatbot(
            _completion(_query_json("Portobello Melt"))
        )
        chatbot.history.add(
            "Show me mushroom items.",
            "Try Mushroom Swiss Burger or Portobello Melt.",
            ("Mushroom Swiss Burger", "Portobello Melt"),
        )

        chatbot.formulate_query("What about the second one?")

        prompt = completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn("2. Portobello Melt", prompt)

    def test_arabic_and_mixed_queries_are_passed_with_english_output_rule(self):
        cases = (
            ("هل يوجد برغر بدون جبنة؟", "burger without cheese"),
            ("Can you show me برغر حار?", "spicy burger"),
        )
        for user_query, formulated in cases:
            with self.subTest(user_query=user_query):
                chatbot, completions = _chatbot(
                    _completion(_query_json(formulated))
                )
                result = chatbot.formulate_query(user_query)
                messages = completions.create.call_args.kwargs["messages"]
                self.assertEqual(result["formulated_query"], formulated)
                self.assertIn(user_query, messages[1]["content"])
                self.assertIn("MUST ALWAYS be written in English", messages[0]["content"])

    def test_invalid_category_is_retried_and_not_accepted(self):
        chatbot, completions = _chatbot(
            _completion(_query_json("mushroom items", {"category": "mushrooms"})),
            _completion(_query_json("mushroom items")),
        )

        result = chatbot.formulate_query("Anything with mushrooms?")

        self.assertEqual(result["metadata_filters"], {})
        self.assertEqual(completions.create.call_count, 2)

    def test_order_plan_includes_persistent_order_object(self):
        order_items = [
            {
                "name": "Bacon Burger",
                "quantity": 1,
                "customizations": ["no onions"],
            }
        ]
        result_json = json.dumps(
            {
                "intent": "order",
                "order_action": "update",
                "order_changes": [
                    {
                        "action": "set_quantity",
                        "name": "Bacon Burger",
                        "quantity": 2,
                        "customizations": [],
                    }
                ],
                "referenced_items": ["Bacon Burger"],
                "formulated_query": "Bacon Burger",
                "metadata_filters": {},
                "k": None,
            }
        )
        chatbot, completions = _chatbot(_completion(result_json))
        chatbot.order = {"status": "draft", "items": order_items}
        chatbot.history.add("Add a Bacon Burger.", "I've added it.")

        result = chatbot.formulate_query("Make that two.")

        self.assertEqual(result["order_action"], "update")
        self.assertEqual(result["order_changes"][0]["quantity"], 2)
        schema = completions.create.call_args.kwargs["response_format"][
            "json_schema"
        ]["schema"]
        self.assertIn("order_action", schema["required"])
        self.assertIn("order_changes", schema["required"])
        prompt = completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn('"status": "draft"', prompt)
        self.assertIn('"customizations": ["no onions"]', prompt)
        self.assertIn("Add a Bacon Burger.", prompt)


class ChatbotAnswerTests(unittest.TestCase):
    def test_answer_generation_follows_latest_message_language_and_context(self):
        cases = (
            ("ما مكونات هذا البرغر؟", "يحتوي على فطر وجبنة سويسرية."),
            ("What is its price?", "The listed price is $12."),
        )
        for query, answer in cases:
            with self.subTest(query=query):
                chatbot, completions = _chatbot(_completion(_answer_json(answer)))
                chatbot.history.add(
                    "Tell me about the burger one.",
                    "Mushroom Swiss Burger is a previous recommendation.",
                    ("Mushroom Swiss Burger",),
                )

                result = chatbot.generate_answer(
                    query,
                    {"formulated_query": "Mushroom Swiss Burger"},
                    [
                        {
                            "name": "Mushroom Swiss Burger",
                            "price": 12,
                            "ingredients": ["mushrooms", "Swiss cheese"],
                        }
                    ],
                )

                self.assertEqual(result["answer"], answer)
                prompt = completions.create.call_args.kwargs["messages"][1]["content"]
                self.assertIn(query, prompt)
                self.assertIn("Mushroom Swiss Burger", prompt)
                self.assertIn("Ranked menu items retrieved", prompt)

    def test_answer_prompt_requires_item_focus_and_no_invented_facts(self):
        self.assertIn("do not add unrelated recommendations", GENERATE_ANSWER_SYSTEM_PROMPT)
        self.assertIn("Never invent menu items, ingredients, prices", GENERATE_ANSWER_SYSTEM_PROMPT)
        self.assertIn(
            "clearly say when a requested detail is unavailable",
            GENERATE_ANSWER_SYSTEM_PROMPT.lower(),
        )

    def test_follow_up_respects_prior_dietary_restriction(self):
        chatbot, completions = _chatbot(_completion(_answer_json("No cheese is listed.")))
        chatbot.history.add(
            "I need burgers without cheese.",
            "I found a burger option without cheese.",
            ("Grilled Chicken Burger",),
        )

        chatbot.generate_answer(
            "What are its ingredients?",
            "Grilled Chicken Burger ingredients",
            [{"name": "Grilled Chicken Burger", "ingredients": ["chicken", "lettuce"]}],
        )

        prompt = completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn("without cheese", prompt)
        self.assertIn("Grilled Chicken Burger", prompt)

    def test_missing_information_is_explicitly_prompted_not_filled_in(self):
        chatbot, completions = _chatbot(
            _completion(_answer_json("The retrieved menu document does not list a price."))
        )

        result = chatbot.generate_answer(
            "What is its price?",
            "Mushroom Swiss Burger price",
            [{"name": "Mushroom Swiss Burger", "ingredients": ["mushrooms"]}],
        )

        self.assertIn("does not list a price", result["answer"])
        prompt = completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn("Do not invent information unsupported by the retrieved documents.", prompt)

    def test_answer_accepts_empty_retrieval_and_returns_grounded_response(self):
        chatbot, completions = _chatbot(
            _completion(_answer_json("I couldn't find a matching menu item."))
        )

        result = chatbot.generate_answer("Find a rare dish.", "rare dish", [])

        self.assertEqual(result["answer"], "I couldn't find a matching menu item.")
        prompt = completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn("# Retrieved Menu Documents\n[]", prompt)

    def test_answer_validation_rejects_malformed_estimates(self):
        chatbot, _ = _chatbot(
            _completion(
                _answer_json(
                    "A burger.",
                    [{"food_item_id": "burger-1", "estimated_calories": float("nan")}],
                )
            ),
            _completion(_answer_json("A burger.")),
        )

        result = chatbot.generate_answer("Describe it.", "burger", [])

        self.assertEqual(result["estimated_calories"], [])


class ChatbotErrorHandlingTests(unittest.TestCase):
    def test_canonical_order_labels_and_invalid_partial_update(self):
        bot, _ = _chatbot()
        records = [
            {"name": "chicken tacos"},
            {"name": "nuggets", "customizations": [
                {"name": "choose a dip", "options": [{"name": "bbq"}]}
            ]},
        ]
        taco = {"action": "add", "name": "Chicken Taco", "quantity": 2, "customizations": []}
        nuggets = {**taco, "name": "nuggets", "customizations": ["BBQ dip"]}
        with patch.object(bot, "_search_menu", return_value=(records, [])):
            self.assertEqual(bot._validate_order_changes([taco, nuggets]), [
                {**taco, "name": "chicken tacos"}, {**nuggets, "customizations": ["bbq"]}
            ])
            plan = Chatbot._normalize_plan({
                "intent": "order", "order_action": "update",
                "order_changes": [taco, {**nuggets, "customizations": ["bb"]}],
            }, "add both")
            with patch.object(bot, "formulate_query", return_value=plan):
                self.assertIn("unchanged", bot.chat("add both"))
            self.assertEqual(bot.order["items"], [])

    def test_correction_replaces_contradictory_favorite(self):
        bot, _ = _chatbot()
        bot.user_profile["favorite_foods"] = ["spicy food", "pasta"]
        plan = Chatbot._normalize_plan({
            "intent": "chitchat", "preference_updates": [
                {"action": "add", "kind": "disliked_ingredient", "value": "spicy"}
            ],
        }, "I don't like spicy food")
        self.assertEqual(plan["intent"], "recommend")
        bot._apply_preference_updates(plan["preference_updates"])
        self.assertEqual(bot.user_profile["favorite_foods"], ["pasta"])
        self.assertEqual(bot.user_profile["disliked_ingredients"], ["spicy"])

    def test_preference_updates_merge_and_remove_without_erasing_unrelated_values(self):
        chatbot, _ = _chatbot()
        chatbot.user_profile["favorite_foods"] = ["tacos"]
        chatbot.user_profile["dietary_preferences"] = ["vegetarian"]

        chatbot._apply_preference_updates([
            {"action": "remove", "kind": "favorite_food", "value": "tacos"},
            {"action": "add", "kind": "favorite_food", "value": "pasta"},
            {"action": "set", "kind": "budget", "value": "under $20"},
            {"action": "add", "kind": "allergy", "value": "peanuts"},
        ])

        self.assertEqual(chatbot.user_profile["favorite_foods"], ["pasta"])
        self.assertEqual(chatbot.user_profile["dietary_preferences"], ["vegetarian"])
        self.assertEqual(chatbot.user_profile["budget"], "under $20")
        self.assertEqual(chatbot.user_profile["allergies"], [])

    def test_order_change_requires_menu_name_and_supported_customization(self):
        chatbot, _ = _chatbot()
        chatbot._remember([{"name": "Classic Burger", "customizations": [{"options": ["no onions"]}]}])
        valid = {"action": "add", "name": "Classic Burger", "quantity": 1, "customizations": ["no onions"]}
        invalid = {"action": "add", "name": "Imaginary Burger", "quantity": 1, "customizations": []}
        bad_customization = {"action": "add", "name": "Classic Burger", "quantity": 1, "customizations": ["add gold"]}

        self.assertEqual(chatbot._validate_order_changes([valid]), [valid])
        self.assertEqual(chatbot._validate_order_changes([invalid, bad_customization]), [])

    def test_customer_memory_retrieval_failure_does_not_break_chatbot(self):
        with patch("src.services.supabase.customer_memory.load_customer_memory", side_effect=RuntimeError("offline")):
            # Loading is lazy-imported and best effort.
            chatbot, _ = _chatbot()
            chatbot.user_id = "customer-1"
            chatbot._load_customer_memory()

        self.assertIn("favorite_foods", chatbot.user_profile)

    def test_invalid_json_retries_then_succeeds(self):
        chatbot, completions = _chatbot(
            _completion("not json"),
            _completion(_query_json("Mushroom Swiss Burger")),
        )

        result = chatbot.formulate_query("Tell me about the burger one.")

        self.assertEqual(result["formulated_query"], "Mushroom Swiss Burger")
        self.assertEqual(completions.create.call_count, 2)

    def test_empty_response_retries_then_succeeds(self):
        chatbot, completions = _chatbot(
            _completion(""),
            _completion(_query_json("burgers")),
        )

        result = chatbot.formulate_query("Show burgers.")

        self.assertEqual(result["formulated_query"], "burgers")
        self.assertEqual(completions.create.call_count, 2)

    def test_groq_request_failure_uses_chat_fallback(self):
        request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
        api_error = groq.APIConnectionError(request=request)
        chatbot, completions = _chatbot(
            api_error,
            api_error,
            _completion(_answer_json("Here are the matching options.")),
        )
        retrieved = {"results": [{"id": "item-1", "name": "Burger"}]}

        with patch("src.services.chat.chatbot.retrieve_menu", return_value=retrieved) as search:
            answer = chatbot.chat("Show me burgers.")

        self.assertEqual(answer, "Here are the matching options.")
        self.assertEqual(search.call_args.kwargs["query"], "Show me burgers.")
        self.assertEqual(search.call_args.kwargs["filters"], {})
        self.assertEqual(completions.create.call_count, 3)

    def test_json_validation_api_error_retries_in_json_object_mode(self):
        request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
        response = httpx.Response(400, request=request)
        api_error = groq.BadRequestError(
            "JSON validation failed",
            response=response,
            body={"error": {"code": "json_validate_failed"}},
        )
        chatbot, completions = _chatbot(
            api_error,
            _completion(_query_json("burgers")),
        )

        chatbot.formulate_query("Show burgers.")

        self.assertEqual(completions.create.call_count, 2)
        self.assertEqual(
            completions.create.call_args_list[0].kwargs["response_format"]["type"],
            "json_schema",
        )
        self.assertEqual(
            completions.create.call_args_list[1].kwargs["response_format"]["type"],
            "json_object",
        )

    def test_chat_falls_back_when_both_formulation_responses_are_invalid(self):
        chatbot, _ = _chatbot(
            _completion("not json"),
            _completion(None),
            _completion(_answer_json("Here is a safe response.")),
        )

        with patch(
            "src.services.chat.chatbot.retrieve_menu",
            return_value={"results": []},
        ) as search:
            answer = chatbot.chat("Find a burger.")

        self.assertEqual(answer, "Here is a safe response.")
        self.assertEqual(search.call_args.kwargs["query"], "Find a burger.")
        self.assertEqual(search.call_args.kwargs["filters"], {})

    def test_chat_returns_generated_recommendation_answer_with_cards(self):
        chatbot, _ = _chatbot(_completion(_query_json("burgers")))
        generated_answer = (
            "Burger's smoky flavor and crispy edges make it a great fit for your request."
        )
        chatbot.generate_answer = Mock(return_value={"answer": generated_answer})

        with patch(
            "src.services.chat.chatbot.retrieve_menu",
            return_value={"results": [{"id": "item-1", "name": "Burger"}]},
        ):
            answer = chatbot.chat("Show me burgers.")

        self.assertEqual(answer, generated_answer)
        self.assertEqual(
            chatbot.last_recommendations,
            [{"id": "item-1", "name": "Burger"}],
        )

    def test_failed_answer_generation_returns_language_appropriate_fallback(self):
        cases = (
            ("هل يوجد برغر؟", "عذرًا"),
            ("Can you help with برغر?", "Sorry"),
        )
        for query, expected in cases:
            with self.subTest(query=query):
                chatbot, _ = _chatbot(
                    _completion(_query_json("burger")),
                    _completion("not json"),
                    _completion("not json"),
                )

                with patch(
                    "src.services.chat.chatbot.retrieve_menu",
                    return_value={"results": []},
                ):
                    answer = chatbot.chat(query)

                self.assertIn(expected, answer)

    def test_order_additions_preserve_other_items_and_customizations(self):
        burger = {
            "action": "add",
            "name": "Classic Cheeseburger",
            "quantity": 1,
            "customizations": [],
        }
        soda = {
            "action": "add",
            "name": "Strawberry Soda",
            "quantity": 2,
            "customizations": [],
        }
        pizza = {
            "action": "add",
            "name": "Margherita Pizza",
            "quantity": 1,
            "customizations": ["regular size"],
        }
        customize_pizza = {
            "action": "set_customizations",
            "name": "Margherita Pizza",
            "quantity": None,
            "customizations": ["regular size", "chili flakes", "extra cheese"],
        }

        def plan(intent, action, changes):
            return {
                "intent": intent,
                "order_action": action,
                "order_changes": changes,
                "referenced_items": [change["name"] for change in changes],
                "formulated_query": "menu item",
                "metadata_filters": {},
                "k": None,
            }

        chatbot, _ = _chatbot()
        with patch.object(
            chatbot,
            "formulate_query",
            side_effect=[
                plan("order", "update", [burger]),
                plan("item_details", "none", []),
                plan("order", "update", [soda]),
                plan("order", "update", [pizza]),
                plan("order", "update", [customize_pizza]),
                plan("order", "submit", []),
            ],
        ), patch.object(
            chatbot, "generate_answer", return_value={"answer": "Order updated."}
        ), patch(
            "src.services.chat.chatbot.retrieve_menu",
            return_value={"results": []},
        ):
            chatbot.chat("I'll take a classic cheeseburger.")
            chatbot.chat("What customization options can I get?")
            chatbot.chat("Add two strawberry sodas.")
            chatbot.chat("Add a margherita pizza.")
            chatbot.chat("Make it regular with chili flakes and extra cheese.")
            answer = chatbot.chat("Submit my order.")

        self.assertEqual(chatbot.order["status"], "submitted")
        self.assertEqual(
            chatbot.order["items"],
            [
                {
                    "name": "Classic Cheeseburger",
                    "quantity": 1,
                    "customizations": [],
                },
                {
                    "name": "Strawberry Soda",
                    "quantity": 2,
                    "customizations": [],
                },
                {
                    "name": "Margherita Pizza",
                    "quantity": 1,
                    "customizations": [
                        "regular size",
                        "chili flakes",
                        "extra cheese",
                    ],
                },
            ],
        )
        self.assertIn("Your order is confirmed", answer)
        self.assertIn("2 × Strawberry Soda", answer)
        self.assertEqual(chatbot.history.entries[-1].answer, answer)

    def test_vague_order_reference_uses_most_recent_menu_item(self):
        chatbot, _ = _chatbot()
        chatbot.order = {
            "status": "draft",
            "items": [
                {
                    "name": "Classic Cheeseburger",
                    "quantity": 1,
                    "customizations": ["well done", "extra cheese"],
                }
            ],
        }
        chatbot.history.add(
            "Is there any soda?",
            "Strawberry Soda is available. Would you like to add it?",
            ("Strawberry Soda",),
        )
        chatbot.formulate_query = Mock(
            return_value={
                "intent": "order",
                "order_action": "update",
                "order_changes": [
                    {
                        "action": "add",
                        "name": "Classic Cheeseburger",
                        "quantity": 2,
                        "customizations": [],
                    }
                ],
                "referenced_items": ["Classic Cheeseburger"],
                "formulated_query": "menu item",
                "metadata_filters": {},
                "k": None,
            }
        )
        chatbot.generate_answer = Mock(return_value={"answer": "Added."})

        with patch(
            "src.services.chat.chatbot.retrieve_menu",
            return_value={"results": []},
        ) as search:
            chatbot.chat("ok good, and 2 of that one")

        self.assertIn("Strawberry Soda", search.call_args.kwargs["query"])
        self.assertEqual(
            chatbot.order["items"],
            [
                {
                    "name": "Classic Cheeseburger",
                    "quantity": 1,
                    "customizations": ["well done", "extra cheese"],
                },
                {
                    "name": "Strawberry Soda",
                    "quantity": 2,
                    "customizations": [],
                },
            ],
        )


if __name__ == "__main__":
    unittest.main()
