"""Agentic doubt solver using hybrid RAG and Gemma 4."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import UTC, datetime
from typing import Any

from saksham.config import settings
from saksham.models.llm_client import llm_client
from saksham.pipelines.progress import set_progress
from saksham.rag.qdrant_store import get_store
from saksham.utils.text import clean_reasoning_tokens

logger = logging.getLogger(__name__)

LANGUAGE_NAMES = {
    "hi": "Hindi",
    "te": "Telugu",
    "bn": "Bengali",
    "en": "English",
}


def _load_prompt(name: str) -> str:
    path = settings.prompts_dir / f"{name}.txt"
    return path.read_text(encoding="utf-8")


class DoubtAgent:
    """Agent that answers student doubts using hybrid RAG."""

    def __init__(self) -> None:
        self.store = get_store()
        self.system_prompt = _load_prompt("doubt_agent")

    async def solve(
        self,
        question: str,
        language: str,
        prefer_local: bool = False,
        job_id: str | None = None,
    ) -> dict[str, Any]:
        """Solve a doubt in the given language."""
        language_name = LANGUAGE_NAMES.get(language, language)

        # Step 1: retrieve relevant context
        if job_id:
            set_progress(job_id, "retrieving")
        results = await asyncio.to_thread(self.store.hybrid_search, question, settings.top_k)
        context = [
            (
                f"{result.get('source', 'Uploaded document')}"
                f" (page {result.get('page', '?')}): {result['text']}"
            )
            for result in results
        ]
        if job_id:
            set_progress(job_id, "generating", sources=len(context))

        # Step 2: build messages
        system_msg = self.system_prompt.replace("{{language_name}}", language_name)
        system_msg = system_msg.replace("{{date}}", datetime.now(UTC).isoformat())

        context_block = "\n\n".join(
            f"[Source {i+1}] {text}" for i, text in enumerate(context)
        )

        user_prompt = (
            f"Student question ({language_name}): {question}\n\n"
            f"Retrieved context:\n{context_block}\n\n"
            f"Answer in {language_name} using the hybrid style. "
            f"Cite sources like [Source 1], [Source 2]."
        )

        messages = [
            {"role": "system", "content": system_msg},
            {"role": "user", "content": user_prompt},
        ]

        # Step 3: generate answer
        response = await llm_client.generate(
            messages,
            temperature=0.3,
            max_tokens=1024,
            prefer_local=prefer_local,
        )

        return {
            "question": question,
            "language": language,
            "answer": clean_reasoning_tokens(response.text),
            "provider": response.provider,
            "model": response.model,
            "sources": results,
        }

    async def agentic_solve(
        self,
        question: str,
        language: str,
        max_iterations: int = 3,
        prefer_local: bool = False,
    ) -> dict[str, Any]:
        """Agentic solve with optional tool-use loop."""
        language_name = LANGUAGE_NAMES.get(language, language)
        system_msg = self.system_prompt.replace("{{language_name}}", language_name)
        system_msg = system_msg.replace("{{date}}", datetime.now(UTC).isoformat())

        tools = [
            {
                "type": "function",
                "function": {
                    "name": "hybrid_search",
                    "description": "Search the knowledge base for relevant context",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "query": {
                                "type": "string",
                                "description": "Search query in English",
                            }
                        },
                        "required": ["query"],
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "answer_from_context",
                    "description": "Produce final answer from retrieved context",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "answer": {
                                "type": "string",
                                "description": f"Final answer in {language_name}",
                            }
                        },
                        "required": ["answer"],
                    },
                },
            },
        ]

        messages = [
            {"role": "system", "content": system_msg},
            {"role": "user", "content": question},
        ]

        tool_results: list[dict[str, Any]] = []
        final_answer = ""
        last_provider = ""
        last_model = ""

        for iteration in range(max_iterations):
            response = await llm_client.generate(
                messages,
                temperature=0.3,
                max_tokens=1024,
                tools=tools,
                tool_choice="auto",
                prefer_local=prefer_local,
            )
            last_provider = response.provider
            last_model = response.model

            # Try to parse tool calls
            tool_calls = self._parse_tool_calls(response.text)
            if not tool_calls:
                final_answer = clean_reasoning_tokens(response.text)
                break

            for call in tool_calls:
                if call["tool"] == "hybrid_search":
                    query = call["arguments"].get("query", question)
                    results = await asyncio.to_thread(
                        self.store.hybrid_search, query, settings.top_k
                    )
                    tool_results.extend(results)
                    messages.append(
                        {
                            "role": "tool",
                            "content": json.dumps(
                                {"results": results}, ensure_ascii=False
                            ),
                        }
                    )
                elif call["tool"] == "answer_from_context":
                    final_answer = clean_reasoning_tokens(call["arguments"].get("answer", ""))
                    break

            if final_answer:
                break

        if not final_answer:
            # Fallback to direct answer
            result = await self.solve(question, language, prefer_local=prefer_local)
            return result

        return {
            "question": question,
            "language": language,
            "answer": clean_reasoning_tokens(final_answer),
            "provider": last_provider,
            "model": last_model,
            "sources": tool_results[: settings.top_k],
            "iterations": iteration + 1,
        }

    @staticmethod
    def _parse_tool_calls(text: str) -> list[dict[str, Any]]:
        """Parse tool calls from LLM output."""
        try:
            data = json.loads(text)
            if "tool_calls" in data and isinstance(data["tool_calls"], list):
                return data["tool_calls"]
        except json.JSONDecodeError:
            pass
        return []


async def solve_doubt(
    question: str,
    language: str = "hi",
    agentic: bool = False,
    prefer_local: bool = False,
    job_id: str | None = None,
) -> dict[str, Any]:
    agent = DoubtAgent()
    if agentic:
        return await agent.agentic_solve(question, language, prefer_local=prefer_local)
    return await agent.solve(question, language, prefer_local=prefer_local, job_id=job_id)
