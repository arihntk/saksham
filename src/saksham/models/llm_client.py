"""Multi-provider LLM client with local LiteRT-LM fallback."""

from __future__ import annotations

import asyncio
import json
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

import httpx
from openai import AsyncOpenAI

from saksham.config import settings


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
        self.cooldown_seconds: float = 60.0

    @abstractmethod
    async def generate(
        self,
        messages: list[dict[str, str]],
        model: str,
        temperature: float = 0.3,
        max_tokens: int = 1024,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | None = None,
    ) -> LLMResponse:
        ...

    def is_available(self) -> bool:
        return time.time() - self.last_error_time > self.cooldown_seconds

    def mark_error(self) -> None:
        self.last_error_time = time.time()


class OpenAICompatibleProvider(LLMProvider):
    """Cloud provider using the OpenAI-compatible API format."""

    def __init__(
        self,
        name: str,
        api_key: str,
        base_url: str,
        default_model: str,
        timeout: float = 120.0,
    ) -> None:
        super().__init__(name)
        self.api_key = api_key
        self.base_url = base_url
        self.default_model = default_model
        self.client = AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=timeout)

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
            return LLMResponse(
                text=text,
                provider=self.name,
                model=model,
                usage=response.usage.model_dump() if response.usage else None,
            )
        except Exception as exc:
            self.mark_error()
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

    async def is_healthy(self) -> bool:
        try:
            resp = await self._client.get(f"{self.base_url}/models", timeout=5.0)
            return resp.status_code == 200
        except Exception:
            return False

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
            return LLMResponse(
                text=text,
                provider=self.name,
                model=model,
                usage=data.get("usage"),
            )
        except Exception as exc:
            self.mark_error()
            raise exc

    async def close(self) -> None:
        await self._client.aclose()


class RotatingLLMClient:
    """Rotates between cloud providers and falls back to local LiteRT-LM."""

    def __init__(self) -> None:
        self.providers: list[LLMProvider] = []

        # NVIDIA Gemma 4 31B
        if settings.nvidia_api_key:
            self.providers.append(
                OpenAICompatibleProvider(
                    name="nvidia",
                    api_key=settings.nvidia_api_key,
                    base_url=settings.nvidia_base_url,
                    default_model="google/gemma-4-31b-it",
                )
            )

        # Google AI Studio
        if settings.google_ai_studio_api_key:
            self.providers.append(
                OpenAICompatibleProvider(
                    name="google-ai-studio",
                    api_key=settings.google_ai_studio_api_key,
                    base_url=settings.google_ai_studio_base_url,
                    default_model="gemma-4-31b-it",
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
        """Generate with rotation, fallback, and optional local preference."""

        async with self._lock:
            # If local is preferred and healthy, try it first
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
                    except Exception:
                        self.local_provider.mark_error()

            # Try cloud providers in round-robin
            attempts = len(self.providers)
            for _ in range(attempts):
                provider = self.providers[self._current_index]
                self._current_index = (self._current_index + 1) % len(self.providers)

                if not provider.is_available():
                    continue

                try:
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
                    last_error = exc

            raise RuntimeError(f"All LLM providers failed. Last error: {last_error}")

    async def local_status(self) -> dict[str, Any]:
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
