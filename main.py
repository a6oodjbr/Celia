"""Run an interactive Dine Agent chat session."""

from src.services.chat import Chatbot
from src.services.supabase.embeddings import warm_up_model


if __name__ == "__main__":
    print("Loading the menu... one moment, please.")
    warm_up_model()
    chatbot = Chatbot()
    print("\nWelcome to Dine Agent! I’m here to help you choose something delicious.")
    print("Tell me what you’re in the mood for, or ask me about any menu item.")
    print("Type 'exit' or 'quit' whenever you’d like to leave.\n")
    while True:
        try:
            query = input("You: ")
        except (EOFError, KeyboardInterrupt):
            print()
            break

        if query.strip().lower() in {"exit", "quit"}:
            break
        if not query.strip():
            continue

        answer = chatbot.chat(query)
        print(f"\nDine Agent: {answer}\n")
