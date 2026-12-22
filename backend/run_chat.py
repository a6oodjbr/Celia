"""Run an interactive Celia chat session in the terminal."""

from src.api.main import app

from src.services.chat import Chatbot
from src.services.supabase.embeddings import warm_up_model


if __name__ == "__main__":
    print("Loading the model... one moment, please.")
    warm_up_model()
    allergy_answer = input(
        "Before we begin, do you have any food allergies? "
        "Enter them separated by commas, or type 'none': "
    ).strip()
    allergies = (
        []
        if not allergy_answer or allergy_answer.casefold() in {"none", "no", "nope"}
        else [allergy.strip() for allergy in allergy_answer.split(",")]
    )
    user_id = input("User ID: ").strip()
    if not user_id:
        raise SystemExit("A user ID is required to submit an order.")
    chatbot = Chatbot(user_id=user_id)
    chatbot.set_allergies(allergies)
    print("\nWelcome to Celia! I’m here to help you choose something delicious.")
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
        print(f"\nCelia: {answer}\n")
