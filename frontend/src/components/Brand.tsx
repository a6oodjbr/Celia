import { Icon } from "./Icon";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <span className="brand-mark">
        <span>C</span>
        <i>âœ¦</i>
      </span>
      {!compact && (
        <span className="brand-name">
          Celia<small>A smarter dining experience</small>
        </span>
      )}
    </div>
  );
}

export type Lang = "en" | "ar";

export function UtilityButtons({
  lang,
  setLang,
  dark,
  setDark,
}: {
  lang: Lang;
  setLang: (l: Lang) => void;
  dark: boolean;
  setDark: (v: boolean) => void;
}) {
  return (
    <div className="utility-buttons">
      <button className="icon-btn" onClick={() => setDark(!dark)} aria-label="Toggle color mode">
        <Icon name={dark ? "sun" : "moon"} size={18} />
      </button>
      <button className="lang-btn" onClick={() => setLang(lang === "en" ? "ar" : "en")}>
        <Icon name="globe" size={17} />
        {lang === "en" ? "Ø¹" : "EN"}
      </button>
    </div>
  );
}


