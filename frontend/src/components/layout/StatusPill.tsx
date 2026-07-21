import { useSystem } from "../../context/SystemContext";
import { useI18n } from "../../i18n/I18nContext";
import styles from "./StatusPill.module.css";

export default function StatusPill() {
  const { mode } = useSystem();
  const { t } = useI18n();
  const online = mode !== "offline";
  return (
    <div className={`${styles.pill} ${online ? styles.online : styles.offline}`}>
      <span className={styles.dot} />
      <span>{t(`status.${mode}`)}</span>
    </div>
  );
}
