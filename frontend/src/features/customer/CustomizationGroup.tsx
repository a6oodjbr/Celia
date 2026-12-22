import type { MenuCustomization } from "../../dtos/menu";
import type { Lang } from "../../components/Brand";
import { useText } from "../../language";

export default function CustomizationGroup({ group, choices, lang, onToggle }: {
  group: MenuCustomization;
  choices: string[];
  lang: Lang;
  onToggle: (id: string) => void;
}) {
  const t = useText();
  const min = Math.max(group.required ? 1 : 0, group.minSelections ?? 0);
  const max = group.maxSelections;
  const single = max === 1;
  return <div className="customization-options" role="group" aria-label={t(group.name)}>
    <small><strong>{t(group.name)}</strong> · {min ? t("Required") : t("Optional")}
      {min > 1 && (lang === "ar" ? " · الحد الأدنى " : " · Minimum ") + min}
      {max ? " · " + choices.length + " / " + max : null}
    </small>
    {group.options.map(option => {
      const active = choices.includes(option.id);
      return <button key={option.id} type="button" className={active ? "active" : ""} aria-pressed={active}
        disabled={Boolean(!single && max && choices.length >= max && !active)}
        onClick={() => onToggle(option.id)}>
        {t(option.name)}
        {option.priceDelta ? <b dir="ltr">{option.priceDelta > 0 ? "+" : "−"}$ {Math.abs(option.priceDelta).toFixed(2)}</b> : null}
      </button>;
    })}
  </div>;
}
