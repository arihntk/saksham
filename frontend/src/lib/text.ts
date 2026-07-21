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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function latexToSpoken(expr: string): string {
  let s = expr.trim();
  s = s.replace(/\\sqrt\{([^}]+)\}/g, "square root of $1");
  s = s.replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "$1 over $2");
  s = s.replace(/\\[a-zA-Z]+/g, " ");
  s = s.replace(/_/g, " ").replace(/\^/g, " to the power ");
  s = s.replace(/[{}]/g, "");
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Convert the LLM markdown subset to safe HTML for browser rendering.
 * Escapes all content first, then converts recognised patterns to tags.
 */
export function renderMarkdown(input: unknown): string {
  let text = escapeHtml(cleanReasoningText(input));

  // Strip [Source N] citations
  text = text.replace(/\s*\[Source\s+\d+\]/gi, "");
  // Inline LaTeX → readable text in <em>
  text = text.replace(/\$([^$]+)\$/g, (_m, expr: string) => `<em>${escapeHtml(latexToSpoken(expr))}</em>`);
  // Bold / italic / code
  text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "<em>$1</em>");
  text = text.replace(/`([^`]+)`/g, "<code>$1</code>");
  // Headings → plain text
  text = text.replace(/^#{1,6}\s+/gm, "");

  // Block-level: lists and paragraphs
  const lines = text.split("\n");
  const out: string[] = [];
  let inOl = false;
  let inUl = false;

  for (const line of lines) {
    const stripped = line.trim();
    const olMatch = stripped.match(/^(\d+)[.)]\s+(.*)/);
    const ulMatch = stripped.match(/^[-*]\s+(.*)/);

    if (olMatch) {
      if (!inOl) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        out.push("<ol>");
        inOl = true;
      }
      out.push(`<li>${olMatch[2]}</li>`);
    } else if (ulMatch) {
      if (!inUl) {
        if (inOl) { out.push("</ol>"); inOl = false; }
        out.push("<ul>");
        inUl = true;
      }
      out.push(`<li>${ulMatch[1]}</li>`);
    } else {
      if (inOl) { out.push("</ol>"); inOl = false; }
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (stripped) out.push(`<p>${stripped}</p>`);
    }
  }
  if (inOl) out.push("</ol>");
  if (inUl) out.push("</ul>");

  return out.join("\n");
}
