import type { ReactNode } from "react";
import type { TabKey } from "../../lib/types";
import LanguageSelect from "./LanguageSelect";
import ThemeToggle from "./ThemeToggle";
import StatusPill from "./StatusPill";
import styles from "./Sidebar.module.css";

interface NavItem {
  key: TabKey;
  label: string;
  hint: string;
  icon: ReactNode;
}

const NAV: NavItem[] = [
  {
    key: "video",
    label: "Video dubbing",
    hint: "Translate & dub lectures",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m10 9 5 3-5 3z" />
      </svg>
    ),
  },
  {
    key: "doubt",
    label: "Doubt solver",
    hint: "Ask from your documents",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        <path d="M9.5 9a2.5 2.5 0 1 1 3 2.5V13" />
        <path d="M12 16.5h.01" />
      </svg>
    ),
  },
  {
    key: "study",
    label: "Study material",
    hint: "Bilingual PDF conversion",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    ),
  },
];

interface SidebarProps {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
}

export default function Sidebar({ active, onSelect }: SidebarProps) {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <span className={styles.mark}>स</span>
        <span className={styles.name}>Saksham</span>
      </div>

      <nav className={styles.nav} role="tablist" aria-label="Features">
        {NAV.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active === item.key}
            className={`${styles.item} ${active === item.key ? styles.active : ""}`}
            onClick={() => onSelect(item.key)}
          >
            <span className={styles.icon}>{item.icon}</span>
            <span className={styles.itemText}>
              <span className={styles.itemLabel}>{item.label}</span>
              <span className={styles.itemHint}>{item.hint}</span>
            </span>
          </button>
        ))}
      </nav>

      <div className={styles.footer}>
        <LanguageSelect />
        <div className={styles.controls}>
          <StatusPill />
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
