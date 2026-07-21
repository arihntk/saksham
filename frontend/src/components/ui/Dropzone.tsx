import { useId, useRef, useState } from "react";
import styles from "./Dropzone.module.css";

interface DropzoneProps {
  accept: string;
  file: File | null;
  onFile: (file: File | null) => void;
  title?: string;
  meta?: string;
  compact?: boolean;
  disabled?: boolean;
}

export default function Dropzone({
  accept,
  file,
  onFile,
  title = "Drop file or click to browse",
  meta,
  compact = false,
  disabled = false,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputId = useId();

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) onFile(dropped);
  };

  return (
    <div
      className={`${styles.zone} ${compact ? styles.compact : ""} ${dragOver ? styles.dragOver : ""} ${
        disabled ? styles.disabled : ""
      }`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(event) => {
        if (!disabled && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        disabled={disabled}
        onChange={(event) => onFile(event.target.files?.[0] ?? null)}
      />
      <p className={styles.title}>{title}</p>
      {meta && <p className={styles.meta}>{meta}</p>}
      {file && <p className={styles.file}>{file.name}</p>}
    </div>
  );
}
