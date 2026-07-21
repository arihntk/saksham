import { useSystem } from "../../context/SystemContext";
import styles from "./StatusPill.module.css";

const LABELS: Record<string, string> = {
  local: "On-device",
  cloud: "Online",
  offline: "Offline",
};

export default function StatusPill() {
  const { mode } = useSystem();
  const online = mode !== "offline";
  return (
    <div className={`${styles.pill} ${online ? styles.online : styles.offline}`}>
      <span className={styles.dot} />
      <span>{LABELS[mode]}</span>
    </div>
  );
}
