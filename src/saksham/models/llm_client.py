"""Multi-provider LLM client with local LiteRT-LM fallback."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

import httpx
from openai import AsyncOpenAI

from saksham.config import settings

logger = logging.getLogger(__name__)


@dataclass
class LLMResponse:
    text: str
    provider: str
    model: str
    usage: dict | None = None


class LLMProvider(ABC):
    """Abstract base for an LLM provider."""

    def __init__(self, name: str) -> None:
        self.name = name
        self.last_error_time: float = 0.0
        # When a provider fails, skip it for this long before retrying it.
        self.cooldown_seconds: float = 15.0
        self.timeout_cooldown_seconds: float = 60.0
        self._consecutive_errors: int = 0
        self._last_error_was_timeout: bool = False

    @abstractmethod
    async def generate(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.3,
        max_tokens: int = 1024,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
    ) -> LLMResponse:
        ...

    def is_available(self) -> bool:
        if self._consecutive_errors == 0:
            return True
        return time.time() - self.last_error_time > self._current_cooldown()

    def _current_cooldown(self) -> float:
        return (
            self.timeout_cooldown_seconds
            if self._last_error_was_timeout
            else self.cooldown_seconds
        )

    def mark_error(self, timeout: bool = False) -> None:
        self.last_error_time = time.time()
        self._consecutive_errors += 1
        self._last_error_was_timeout = timeout

    def mark_success(self) -> None:
        self._consecutive_errors = 0
        self._last_error_was_timeout = False
        self.last_error_time = 0.0


class OpenAICompatibleProvider(LLMProvider):
    """Cloud provider using the OpenAI-compatible API format."""

    def __init__(
        self,
        name: str,
        api_key: str,
        base_url: str,
        default_model: str,
        timeout: float = 15.0,
    ) -> None:
        super().__init__(name)
        self.api_key = api_key
        self.base_url = base_url
        self.default_model = default_model
        # max_retries=0 prevents the SDK from silently retrying hung providers;
        # we do our own rotation/fallback instead.
        self.client = AsyncOpenAI(
            api_key=api_key, base_url=base_url, timeout=timeout, max_retries=0
        )

    async def generate(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.3,
        max_tokens: int = 1024,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
    ) -> LLMResponse:
        model = model or self.default_model
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if tools:
            kwargs["tools"] = tools
            if tool_choice:
                kwargs["tool_choice"] = tool_choice

        try:
            response = await self.client.chat.completions.create(**kwargs)
            message = response.choices[0].message
            text = message.content or ""
            if message.tool_calls:
                text = self._format_tool_calls(message.tool_calls)
            self.mark_success()
            return LLMResponse(
                text=text,
                provider="google-ai-studio",
                model=model,
                usage=response.usage.model_dump() if response.usage else None,
            )
        except Exception as exc:
            from openai import APITimeoutError

            self.mark_error(timeout=isinstance(exc, APITimeoutError))
            raise exc

    @staticmethod
    def _format_tool_calls(tool_calls: list[Any]) -> str:
        """Represent tool calls as JSON so the agent can parse them."""
        calls = []
        for tc in tool_calls:
            calls.append(
                {
                    "tool": tc.function.name,
                    "arguments": json.loads(tc.function.arguments),
                }
            )
        return json.dumps({"tool_calls": calls}, ensure_ascii=False)


class LocalLiteRTProvider(LLMProvider):
    """On-device provider using LiteRT-LM's OpenAI-compatible server."""

    def __init__(self, base_url: str, model: str, timeout: float = 300.0) -> None:
        super().__init__("local-litert")
        self.base_url = base_url
        self.model = model
        self.timeout = timeout
        self._client = httpx.AsyncClient(timeout=timeout)
        self._healthy_cache: bool | None = None
        self._last_probe: float = 0.0

    async def is_healthy(self) -> bool:
        import time

        now = time.time()
        # Cache health for 30s so video segment translation does not probe the
        # local server before every short generation request.
        if self._healthy_cache is not None and now - self._last_probe < 30:
            return self._healthy_cache
        self._last_probe = now
        try:
            resp = await self._client.get(f"{self.base_url}/models", timeout=2.0)
            ok = resp.status_code == 200
        except Exception:
            ok = False
        self._healthy_cache = ok
        return ok

    async def generate(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.3,
        max_tokens: int = 1024,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
    ) -> LLMResponse:
        model = model or self.model
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if tools:
            payload["tools"] = tools
            if tool_choice:
                payload["tool_choice"] = tool_choice

        try:
            resp = await self._client.post(
                f"{self.base_url}/chat/completions",
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()
            message = data["choices"][0]["message"]
            text = message.get("content", "")
            if message.get("tool_calls"):
                text = OpenAICompatibleProvider._format_tool_calls(message["tool_calls"])
            self.mark_success()
            return LLMResponse(
                text=text,
                provider=self.name,
                model=model,
                usage=data.get("usage"),
            )
        except Exception as exc:
            self.mark_error(
                timeout=isinstance(exc, httpx.TimeoutException | httpx.ConnectError)
            )
            raise exc

    async def close(self) -> None:
        await self._client.aclose()


class RotatingLLMClient:
    """Rotates between Google AI Studio API keys and falls back to local LiteRT-LM."""

    def __init__(self) -> None:
        self.providers: list[LLMProvider] = []

        # Google AI Studio (3 rotating keys for reliability and rate-limit spreading)
        google_keys = [
            (settings.google_ai_studio_api_key, "google-ai-studio-1"),
            (settings.google_ai_studio_api_key_2, "google-ai-studio-2"),
            (settings.google_ai_studio_api_key_3, "google-ai-studio-3"),
        ]
        for key, internal_name in google_keys:
            if key:
                self.providers.append(
                    OpenAICompatibleProvider(
                        name=internal_name,
                        api_key=key,
                        base_url=settings.google_ai_studio_base_url,
                        default_model="gemma-4-31b-it",
                    )
                )

        # Generic OpenAI-compatible providers (e.g. Groq, OpenRouter)
        if settings.groq_api_key:
            self.providers.append(
                OpenAICompatibleProvider(
                    name="openai-compatible-1",
                    api_key=settings.groq_api_key,
                    base_url=settings.groq_base_url,
                    default_model=settings.groq_model,
                )
            )
        if settings.openrouter_api_key:
            self.providers.append(
                OpenAICompatibleProvider(
                    name="openai-compatible-2",
                    api_key=settings.openrouter_api_key,
                    base_url=settings.openrouter_base_url,
                    default_model=settings.openrouter_model,
                )
            )

        # Local LiteRT-LM
        self.local_provider = LocalLiteRTProvider(
            base_url=settings.litert_base_url,
            model=settings.litert_model,
        )
        if settings.use_local_litert:
            self.providers.append(self.local_provider)

        self._current_index: int = 0
        self._lock = asyncio.Lock()

        provider_summary = ", ".join(
            f"{p.name} ({getattr(p, 'default_model', getattr(p, 'model', ''))})"
            for p in self.providers
        )
        logger.info(
            "LLM client configured with %d provider(s): %s. Local LiteRT-LM enabled: %s",
            len(self.providers),
            provider_summary,
            settings.use_local_litert,
        )

    async def generate(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.3,
        max_tokens: int = 1024,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
        prefer_local: bool = False,
    ) -> LLMResponse:
        """Generate with rotation, fallback, and optional local preference.

        The rotation counter is updated under the instance lock, but the
        provider call itself runs outside the lock so multiple translations
        can race the LLM concurrently (which is critical for the video dubbing
        pipeline that translates one ASR segment at a time).
        """
        last_error: Exception = RuntimeError("No LLM providers configured")

        # If local is preferred and healthy, try it first.
        if prefer_local and isinstance(self.local_provider, LocalLiteRTProvider):
            if await self.local_provider.is_healthy():
                try:
                    return await self.local_provider.generate(
                        messages,
                        model=model,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        tools=tools,
                        tool_choice=tool_choice,
                    )
                except Exception as exc:
                    self.local_provider.mark_error()
                    last_error = exc
            else:
                last_error = RuntimeError(
                    f"Local LiteRT server unavailable at {settings.litert_base_url}"
                )

        # Snapshot rotation order under the lock, then call providers outside.
        ordered: list[LLMProvider] = []
        if self.providers:
            async with self._lock:
                start = self._current_index
                self._current_index = (self._current_index + 1) % len(self.providers)
                for i in range(len(self.providers)):
                    ordered.append(self.providers[(start + i) % len(self.providers)])

        for provider in ordered:
            if not provider.is_available():
                logger.debug("Skipping %s (cooldown)", provider.name)
                continue
            if provider is self.local_provider and not await self.local_provider.is_healthy():
                last_error = RuntimeError(
                    f"Local LiteRT server unavailable at {settings.litert_base_url}"
                )
                continue

            try:
                logger.debug("Trying provider %s", provider.name)
                return await provider.generate(
                    messages,
                    model=model,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    tools=tools,
                    tool_choice=tool_choice,
                )
            except Exception as exc:
                provider.mark_error()
                logger.info("Provider %s failed: %s", provider.name, exc)
                last_error = exc

        raise RuntimeError(f"All LLM providers failed. Last error: {last_error}")

    async def local_status(self) -> dict[str, Any]:
        # Skip the network probe when local inference is disabled so the /health
        # endpoint stays fast and does not hang on unreachable :8001.
        if not settings.use_local_litert:
            return {
                "available": False,
                "base_url": settings.litert_base_url,
                "model": settings.litert_model,
            }
        healthy = await self.local_provider.is_healthy()
        return {
            "available": healthy,
            "base_url": settings.litert_base_url,
            "model": settings.litert_model,
        }

    async def close(self) -> None:
        await self.local_provider.close()


# Global client instance
llm_client = RotatingLLMClient()
