import { useText } from "../language";
import { Icon } from "./Icon";

export function LogoMark({ className = "brand-mark", alt = "" }: { className?: string; alt?: string }) {
  return <img className={className} src={import.meta.env.BASE_URL + "celia-logo.svg"} alt={alt} />;
}

export function Logo({ compact = false }: { compact?: boolean }) {
  const t = useText();
  return (
    <div className="brand">
      <LogoMark alt={compact ? "Celia" : ""} />
      {!compact && (
        <span className="brand-name">
          Celia<small>{t("A smarter dining experience")}</small>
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
  const t = useText();
  return (
    <div className="utility-buttons">
      <button type="button" className="icon-btn" onClick={() => setDark(!dark)} aria-label={t("Toggle color mode")}>
        <Icon name={dark ? "sun" : "moon"} size={18} />
      </button>
      <button type="button" className="lang-btn" onClick={() => setLang(lang === "en" ? "ar" : "en")}>
        <Icon name="globe" size={17} />
        {lang === "en" ? "ع" : "EN"}
      </button>
    </div>
  );
}


