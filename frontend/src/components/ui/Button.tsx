import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useI18n } from "../../i18n/I18nContext";
import styles from "./Button.module.css";

type Variant = "primary" | "secondary" | "ghost";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  children: ReactNode;
}

export default function Button({
  variant = "primary",
  loading = false,
  disabled,
  children,
  className,
  ...rest
}: ButtonProps) {
  const { t } = useI18n();
  return (
    <button
      className={`${styles.btn} ${styles[variant]} ${className ?? ""}`}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className={styles.spinner} aria-hidden="true" />}
      <span>{loading ? t("common.working") : children}</span>
    </button>
  );
}
