import json
from collections import Counter

from src.data_saver import save_to_csv, save_to_json
from src.scraper import scrape_foods


def main() -> None:
    foods = scrape_foods()
    print(f"Extracted {len(foods)} items from the website.")
    print(type(foods))

    save_to_json("data/menu.json", foods)
    save_to_csv("data/menu.csv", foods)

    counts = Counter(food.get("category", "Unknown") for food in foods)

    print(f"\nTotal items extracted: {len(foods)}")
    print(f"Unique categories: {len(counts)}")

    print("\nItems per category:")
    for category, count in sorted(counts.items()):
        print(f"{category}: {count}")

    print("\nFirst item:")
    print(
        json.dumps(foods[0], indent=2, ensure_ascii=False)
        if foods
        else "No items found."
    )

    print("\nSaved: data/menu.json and data/menu.csv")


if __name__ == "__main__":
    main()
