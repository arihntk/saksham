"""Text cleanup helpers for model-generated content."""

from __future__ import annotations

import html as _html
import re

REASONING_TAGS = ("thought", "though", "think", "analysis")

PAREN_RE = re.compile(r"\s*\([^)]*\)")
CITATION_RE = re.compile(r"\s*\[Source\s+\d+\]", re.IGNORECASE)
LATEX_INLINE_RE = re.compile(r"\$([^$]+)\$")
BOLD_RE = re.compile(r"\*\*(.+?)\*\*")
ITALIC_RE = re.compile(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)")
CODE_RE = re.compile(r"`([^`]+)`")
HEADING_RE = re.compile(r"^#{1,6}\s+", re.MULTILINE)
LIST_MARKER_RE = re.compile(r"^(\s*)(?:\d+[.)]\s+|[-*]\s+)", re.MULTILINE)


def clean_reasoning_tokens(text: object) -> str:
    """Remove model reasoning blocks before text is shown or spoken."""
    cleaned = str(text or "")
    for tag in REASONING_TAGS:
        cleaned = re.sub(
            rf"<{tag}\b[^>]*>.*?</{tag}\s*>",
            "",
            cleaned,
            flags=re.IGNORECASE | re.DOTALL,
        )
        # Some local model responses stop after the opening reasoning tag.
        cleaned = re.sub(
            rf"<{tag}\b[^>]*>.*$",
            "",
            cleaned,
            flags=re.IGNORECASE | re.DOTALL,
        )
        cleaned = re.sub(rf"</?{tag}\s*>", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def strip_parentheticals(text: str) -> str:
    """Remove parenthetical explanations for clean TTS output."""
    return PAREN_RE.sub("", text).strip()


def strip_markdown(text: str) -> str:
    """Remove markdown formatting markers, keeping plain text for subtitles."""
    text = BOLD_RE.sub(r"\1", text)
    text = ITALIC_RE.sub(r"\1", text)
    text = CODE_RE.sub(r"\1", text)
    text = HEADING_RE.sub("", text)
    text = LIST_MARKER_RE.sub(r"\1", text)
    return text.strip()


def _latex_to_spoken(expr: str) -> str:
    """Convert a LaTeX expression to an approximate spoken form."""
    expr = expr.strip()
    expr = re.sub(r"\\sqrt\{([^}]+)\}", r"square root of \1", expr)
    expr = re.sub(r"\\frac\{([^}]+)\}\{([^}]+)\}", r"\1 over \2", expr)
    expr = re.sub(r"\\[a-zA-Z]+", " ", expr)
    expr = expr.replace("_", " ").replace("^", " to the power ")
    expr = expr.replace("{", "").replace("}", "")
    return re.sub(r"\s+", " ", expr).strip()


def clean_for_speech(text: str) -> str:
    """Prepare LLM output for text-to-speech by removing visual-only markup."""
    text = CITATION_RE.sub("", text)
    text = LATEX_INLINE_RE.sub(lambda m: _latex_to_spoken(m.group(1)), text)
    text = BOLD_RE.sub(r"\1", text)
    text = ITALIC_RE.sub(r"\1", text)
    text = CODE_RE.sub(r"\1", text)
    text = HEADING_RE.sub("", text)
    text = LIST_MARKER_RE.sub(r"\1", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def markdown_to_html(text: str) -> str:
    """Convert the LLM markdown subset to safe HTML for browser rendering.

    HTML-escapes all content first, then converts recognised markdown
    patterns to tags so user-supplied text cannot inject markup.
    """
    text = _html.escape(text)
    text = CITATION_RE.sub("", text)
    text = LATEX_INLINE_RE.sub(
        lambda m: f"<em>{_html.escape(_latex_to_spoken(m.group(1)))}</em>", text
    )
    text = BOLD_RE.sub(r"<strong>\1</strong>", text)
    text = ITALIC_RE.sub(r"<em>\1</em>", text)
    text = CODE_RE.sub(r"<code>\1</code>", text)
    text = HEADING_RE.sub("", text)

    lines = text.split("\n")
    out: list[str] = []
    in_ol = False
    in_ul = False
    for line in lines:
        stripped = line.strip()
        ol_match = re.match(r"^(\d+)[.)]\s+(.*)", stripped)
        ul_match = re.match(r"^[-*]\s+(.*)", stripped)
        if ol_match:
            if not in_ol:
                if in_ul:
                    out.append("</ul>")
                    in_ul = False
                out.append("<ol>")
                in_ol = True
            out.append(f"<li>{ol_match.group(2)}</li>")
        elif ul_match:
            if not in_ul:
                if in_ol:
                    out.append("</ol>")
                    in_ol = False
                out.append("<ul>")
                in_ul = True
            out.append(f"<li>{ul_match.group(1)}</li>")
        else:
            if in_ol:
                out.append("</ol>")
                in_ol = False
            if in_ul:
                out.append("</ul>")
                in_ul = False
            if stripped:
                out.append(f"<p>{stripped}</p>")
    if in_ol:
        out.append("</ol>")
    if in_ul:
        out.append("</ul>")
    return "\n".join(out)
