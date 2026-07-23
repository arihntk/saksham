import { useEffect, useRef, useState } from "react";
import mermaid from "mermaid";
import styles from "./PipelineArchitecture.module.css";

export interface SpecItem {
  label: string;
  value: string;
}

interface PipelineArchitectureProps {
  title: string;
  diagram: string;
  specs: SpecItem[];
}

function getCSSVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export default function PipelineArchitecture({ title, diagram, specs }: PipelineArchitectureProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  const rendered = useRef(false);

  useEffect(() => {
    if (!open || !containerRef.current || rendered.current) return;

    const brand = getCSSVar("--brand") || "#2563eb";
    const text = getCSSVar("--text") || "#0f172a";
    const textMuted = getCSSVar("--text-muted") || "#475569";
    const surface = getCSSVar("--surface") || "#ffffff";
    const bg = getCSSVar("--bg") || "#f8fafc";
    const border = getCSSVar("--border") || "#e2e8f0";

    mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      themeVariables: {
        background: bg,
        primaryColor: brand,
        primaryTextColor: "#fff",
        primaryBorderColor: brand,
        lineColor: textMuted,
        secondaryColor: surface,
        tertiaryColor: surface,
        clusterBkg: surface,
        clusterBorder: border,
        nodeBorder: border,
        edgeLabelBackground: surface,
        nodeTextColor: text,
        titleColor: text,
        fontSize: "13px",
      },
    });

    const id = `mermaid-${Math.random().toString(36).slice(2, 9)}`;

    mermaid
      .render(id, diagram)
      .then(({ svg }) => {
        if (containerRef.current) {
          containerRef.current.innerHTML = svg;
          rendered.current = true;
        }
      })
      .catch((err) => {
        console.error("Mermaid render failed:", err);
      });
  }, [open, diagram]);

  return (
    <details className={styles.details} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.summary}>{title}</summary>
      <div className={styles.content}>
        <div className={styles.diagramArea} ref={containerRef} />
        <div className={styles.specGrid}>
          {specs.map((spec) => (
            <div key={spec.label} className={styles.specRow}>
              <span className={styles.specLabel}>{spec.label}</span>
              <span className={styles.specValue}>{spec.value}</span>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
