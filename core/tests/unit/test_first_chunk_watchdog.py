

from __future__ import annotations

import httpx
import pytest

from my_agent.errors import LLMTimeoutError
from my_agent.llm.adapters.openai_compat import OpenAICompatAdapter
from my_agent.llm.base import Message


@pytest.mark.asyncio
async def test_stream_first_chunk_watchdog() -> None:






    import asyncio as _asyncio

    class NeverEnds(httpx.AsyncByteStream):
        async def __aiter__(self):
            
            await _asyncio.Event().wait()
            yield b""  

        async def aclose(self) -> None:
            return None

    def handler(request):
        return httpx.Response(200, stream=NeverEnds())

    adapter = OpenAICompatAdapter(
        base_url="https://api.example.com/v1",
        api_key="sk-test",
        model_name="slow-model",
        max_retries=0,
        timeout=0.3,  
        transport=httpx.MockTransport(handler),
    )

    
    with pytest.raises(LLMTimeoutError) as exc:
        async for _ in adapter.stream([Message(role="user", content="hi")]):
            pass
    assert "未返回" in str(exc.value)
    await adapter.aclose()
