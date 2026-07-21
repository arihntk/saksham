import type { ReactNode } from "react";
import styles from "./Card.module.css";

interface CardProps {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}

export default function Card({ title, description, children, className }: CardProps) {
  return (
    <section className={`${styles.card} ${className ?? ""}`}>
      {(title || description) && (
        <header className={styles.head}>
          {title && <h2 className={styles.title}>{title}</h2>}
          {description && <p className={styles.desc}>{description}</p>}
        </header>
      )}
      {children}
    </section>
  );
}
