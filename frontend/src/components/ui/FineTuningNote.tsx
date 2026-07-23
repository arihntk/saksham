import { useState } from "react";
import styles from "./FineTuningNote.module.css";

export interface FTSection {
  heading: string;
  headingKey?: string;
  items: string[];
}

interface FineTuningNoteProps {
  title?: string;
  sections: FTSection[];
  t?: (key: string) => string;
}

export default function FineTuningNote({ title, sections, t }: FineTuningNoteProps) {
  const [open, setOpen] = useState(true);

  return (
    <details className={styles.details} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.summary}>{title ?? "Fine-tuning & customization"}</summary>
      <div className={styles.content}>
        {sections.map((section, index) => (
          <div key={index}>
            <h4 className={styles.sectionHead}>
              {section.headingKey && t ? t(section.headingKey) : section.heading}
            </h4>
            <div className={styles.items}>
              {section.items.map((item, i) => (
                <p key={i} className={styles.item} dangerouslySetInnerHTML={{ __html: item }} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
