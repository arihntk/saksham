import { useRef } from "react";
import styles from "./DemoVideos.module.css";

interface DemoVideosProps {
  note?: string;
}

export default function DemoVideos({ note }: DemoVideosProps) {
  const originalRef = useRef<HTMLVideoElement>(null);
  const tamilRef = useRef<HTMLVideoElement>(null);

  const handlePlay = (active: "original" | "tamil") => {
    if (active === "original" && tamilRef.current) {
      void tamilRef.current.pause();
    } else if (active === "tamil" && originalRef.current) {
      void originalRef.current.pause();
    }
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.grid}>
        <div className={styles.item}>
          <span className={styles.tag}>Original</span>
          <video
            ref={originalRef}
            className={styles.video}
            src="/original.webm"
            controls
            preload="metadata"
            playsInline
            onPlay={() => handlePlay("original")}
          >
            Your browser does not support video playback.
          </video>
        </div>
        <div className={styles.item}>
          <span className={styles.tag}>Tamil</span>
          <video
            ref={tamilRef}
            className={styles.video}
            src="/tamil.webm"
            controls
            preload="metadata"
            playsInline
            onPlay={() => handlePlay("tamil")}
          >
            Your browser does not support video playback.
          </video>
        </div>
      </div>
      {note && <p className={styles.note}>{note}</p>}
    </div>
  );
}
