import { useI18n } from "../../i18n/I18nContext";
import { UI_LANGUAGES, type UILang } from "../../i18n/translations";
import styles from "./InterfaceLanguageSelect.module.css";

export default function InterfaceLanguageSelect() {
  const { uiLang, setUiLang, t } = useI18n();
  return (
    <select
      className={styles.select}
      value={uiLang}
      aria-label={t("uilang.label")}
      title={t("uilang.label")}
      onChange={(event) => setUiLang(event.target.value as UILang)}
    >
      {UI_LANGUAGES.map((item) => (
        <option key={item.value} value={item.value}>
          {item.short}
        </option>
      ))}
    </select>
  );
}
