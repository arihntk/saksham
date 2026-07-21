import { useCallback, useRef, useState } from "react";

interface RecorderOptions {
  onStop: (blob: Blob) => void;
  onError?: (message: string) => void;
}

/** Hold-to-speak recorder built on MediaRecorder; returns a webm audio blob. */
export function useRecorder({ onStop, onError }: RecorderOptions) {
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const start = useCallback(async () => {
    if (recording) return;
    chunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        onStop(blob);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      onError?.("Microphone permission denied.");
    }
  }, [recording, onStop, onError]);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setRecording(false);
  }, []);

  return { recording, start, stop };
}
