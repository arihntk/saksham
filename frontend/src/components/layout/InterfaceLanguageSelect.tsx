import { useI18n } from "../../i18n/I18nContext";
import { UI_LANGUAGES, type UILang } from "../../i18n/translations";
import styles from "./LanguageSelect.module.css";

export default function InterfaceLanguageSelect() {
  const { uiLang, setUiLang, t } = useI18n();
  return (
    <label className={styles.wrap}>
      <span className={styles.label}>{t("uilang.label")}</span>
      <select
        className={styles.select}
        value={uiLang}
        onChange={(event) => setUiLang(event.target.value as UILang)}
      >
        {UI_LANGUAGES.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}
