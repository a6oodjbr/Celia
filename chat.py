"""Run an interactive Dine Agent chat session from the terminal."""

from src.services.chat import Chatbot
from src.services.supabase.embeddings import warm_up_model


def main() -> None:
    user_id = input("User ID: ").strip()
    if not user_id:
        raise SystemExit("A user ID is required to submit an order.")

    print("Loading the menu... one moment, please.")
    warm_up_model()
    chatbot = Chatbot(user_id=user_id)

    print("\nWelcome to Dine Agent!")
    print("Ask about the menu or tell me what you would like to order.")
    print("Type 'exit' or 'quit' to leave.\n")

    while True:
        try:
            query = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break

        if query.lower() in {"exit", "quit"}:
            break
        if not query:
            continue

        try:
            answer = chatbot.chat(query)
        except Exception as exc:
            print(f"\nDine Agent: Sorry, something went wrong: {exc}\n")
            continue

        print(f"\nDine Agent: {answer}\n")


if __name__ == "__main__":
    main()
