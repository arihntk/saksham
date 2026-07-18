"""Internationalization and language utilities."""

from saksham.config import settings

LANGUAGE_NAMES = {
    "hi": "Hindi",
    "te": "Telugu",
    "bn": "Bengali",
    "en": "English",
}


def get_language_name(code: str) -> str:
    """Return display name for a language code."""
    return LANGUAGE_NAMES.get(code, code)


def is_supported_language(code: str) -> bool:
    """Check if a language code is supported."""
    return code in settings.supported_languages
