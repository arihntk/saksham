import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { INDIC_UI_LANGS, translations, type UILang } from "./translations";

const STORAGE_KEY = "saksham-ui-lang";

type TParams = Record<string, string | number>;

interface I18nState {
  uiLang: UILang;
  setUiLang: (lang: UILang) => void;
  t: (key: string, params?: TParams) => string;
}

const I18nCtx = createContext<I18nState | null>(null);

function isUILang(value: string | null): value is UILang {
  return value === "en" || value === "hi" || value === "bn" || value === "ta";
}

function readStored(): UILang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isUILang(saved)) return saved;
  } catch {
    /* localStorage may be unavailable */
  }
  return "en";
}

function interpolate(template: string, params?: TParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [uiLang, setUiLangState] = useState<UILang>(readStored);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-ui-lang", uiLang);
    root.lang = uiLang;
    root.classList.toggle("ui-indic", INDIC_UI_LANGS.includes(uiLang));
  }, [uiLang]);

  const setUiLang = useCallback((lang: UILang) => {
    setUiLangState(lang);
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore persistence failures */
    }
  }, []);

  const t = useCallback(
    (key: string, params?: TParams): string => {
      const dict = translations[uiLang];
      const template = dict[key] ?? translations.en[key] ?? key;
      return interpolate(template, params);
    },
    [uiLang],
  );

  return <I18nCtx.Provider value={{ uiLang, setUiLang, t }}>{children}</I18nCtx.Provider>;
}

export function useI18n(): I18nState {
  const ctx = useContext(I18nCtx);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
