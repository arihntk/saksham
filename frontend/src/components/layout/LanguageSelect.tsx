import { useSystem } from "../../context/SystemContext";
import type { Language } from "../../lib/types";
import styles from "./LanguageSelect.module.css";

const LANGUAGES: { value: Language; label: string }[] = [
  { value: "hi", label: "Hindi" },
  { value: "te", label: "Telugu" },
  { value: "bn", label: "Bengali" },
  { value: "en", label: "English" },
];

export default function LanguageSelect() {
  const { language, setLanguage } = useSystem();
  return (
    <label className={styles.wrap}>
      <span className={styles.label}>Language</span>
      <select
        className={styles.select}
        value={language}
        onChange={(event) => setLanguage(event.target.value as Language)}
      >
        {LANGUAGES.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}
