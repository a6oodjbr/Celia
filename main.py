"""Run an interactive Dine Agent chat session."""

from src.services.chat import Chatbot
from src.services.supabase.embeddings import warm_up_model


if __name__ == "__main__":
    print("Loading menu search model...")
    warm_up_model()
    chatbot = Chatbot()
    print("Ask Dine Agent (type 'exit' or 'quit' to stop).")
    while True:
        try:
            query = input("> ")
        except (EOFError, KeyboardInterrupt):
            print()
            break

        if query.strip().lower() in {"exit", "quit"}:
            break
        if not query.strip():
            continue

        answer = chatbot.chat(query)
        print(f"Formulated query: {chatbot.last_formulated_query}")
        print(f"Retrieved documents: {chatbot.last_retrieved_count}")
        print(f"\nAnswer: {answer}\n\n\n")
