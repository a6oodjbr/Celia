import { useRef } from "react";
import type { MenuItem } from "../../dtos/menu";
import type { Lang } from "../../components/Brand";
import { useText } from "../../language";
import "./customer.css";

export default function RecommendationCarousel({ dishes, lang, onSelect }: {
  dishes: MenuItem[];
  lang: Lang;
  onSelect: (item: MenuItem) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const t = useText();
  const arabic = lang === "ar";
  function slide(direction: number) {
    const rail = track.current;
    if (!rail?.firstElementChild) return;
    rail.scrollBy({ left: direction * (arabic ? -1 : 1) * (rail.firstElementChild.clientWidth + 10), behavior: "smooth" });
  }
  return <section className="picks" aria-label={arabic ? "اقتراحات" : "Recommendations"}>
    <div className="picks-track" ref={track}>
      {dishes.map(item => <button key={item.id} onClick={() => onSelect(item)}>
        {item.image && <img src={item.image} alt="" />}
        <strong>{arabic ? item.nameAr || item.name : item.name}</strong>
        <span><b dir="ltr">$ {item.price.toFixed(2)}</b> · {item.calories ?? "—"} {t("kcal")}</span>
      </button>)}
    </div>
    {dishes.length > 1 && <footer>
      <button aria-label={arabic ? "السابق" : "Previous"} onClick={() => slide(-1)}>{arabic ? "→" : "←"}</button>
      <span>{dishes.length} {arabic ? "خيارات" : "options"}</span>
      <button aria-label={arabic ? "التالي" : "Next"} onClick={() => slide(1)}>{arabic ? "←" : "→"}</button>
    </footer>}
  </section>;
}
