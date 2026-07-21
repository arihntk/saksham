const REASONING_TAGS = ["thought", "though", "think", "analysis"];

/** Remove model reasoning blocks (<thought>/<think>/<analysis>) before display. */
export function cleanReasoningText(input: unknown): string {
  let text = input == null ? "" : String(input);
  for (const tag of REASONING_TAGS) {
    text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "");
    text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, "gi"), "");
    text = text.replace(new RegExp(`<\\/?${tag}\\s*>`, "gi"), "");
  }
  return text.trim();
}

/** Clean and truncate text to a maximum length with an ellipsis. */
export function clip(value: unknown, max: number): string {
  const text = cleanReasoningText(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

type ErrorDetail = string | Array<{ msg?: string }> | Record<string, unknown> | null | undefined;

/** Normalize a FastAPI error `detail` field (string | array | object) to a message. */
export function formatDetail(detail: ErrorDetail): string {
  if (!detail) return "";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => item?.msg || JSON.stringify(item)).join("; ");
  }
  return String(detail);
}
