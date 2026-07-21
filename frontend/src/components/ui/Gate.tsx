import type { ReactNode } from "react";
import styles from "./Gate.module.css";

export interface GateAction {
  label: string;
  onClick: () => void;
}

interface GateProps {
  kind?: "warning" | "error";
  children: ReactNode;
  actions?: GateAction[];
}

export default function Gate({ kind = "warning", children, actions = [] }: GateProps) {
  return (
    <div className={`${styles.gate} ${styles[kind]}`} role="alert">
      <div className={styles.message}>{children}</div>
      {actions.length > 0 && (
        <div className={styles.actions}>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={styles.action}
              onClick={action.onClick}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
