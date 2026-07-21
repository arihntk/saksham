import type { ReactNode } from "react";
import styles from "./ResultCard.module.css";

interface ResultCardProps {
  status: "ok" | "error";
  heading: string;
  children: ReactNode;
}

export default function ResultCard({ status, heading, children }: ResultCardProps) {
  return (
    <div className={styles.result}>
      <div className={`${styles.head} ${status === "error" ? styles.err : styles.ok}`}>
        {heading}
      </div>
      <div className={styles.body}>{children}</div>
    </div>
  );
}
