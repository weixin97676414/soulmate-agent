






























from __future__ import annotations

import logging
import re as _re
from dataclasses import dataclass

from ..errors import ContextOverflowError, LLMError
from ..llm.base import BaseLLM, Message
from ..memory.short_term import MemoryManager
from ..utils.timefmt import format_message_time

logger = logging.getLogger(__name__)



_OVERFLOW_HINTS = (
    "context length",
    "context_length",
    "maximum context",
    "max context",
    "too many tokens",
    "token limit",
    "reduce the length",
    "string too long",
    "context window",
    "maximum number of tokens",
    "input is too long",
    "exceeds the maximum",
)


def looks_like_context_overflow(message: str) -> bool:





    lowered = message.lower()
    return any(hint in lowered for hint in _OVERFLOW_HINTS)


@dataclass
class ContextPolicy:


    
    
    reserve_tokens: int = 1024
    
    keep_recent: int = 6
    
    compress_threshold: float = 0.8
    
    
    
    
    
    max_summary_chars: int = 2400
    
    summarize_budget_tokens: int = 6000














CHECKPOINT_HEADINGS = (
    "目标",          
    "待办请求",      
    "进行中",        
    "下一步",        
    "已完成",        
    "已定决策",      
    "约束与偏好",    
    "精确标识符",    
    "未核实内容",    
)



CHECKPOINT_BUDGET_TOKENS = 6000
CHECKPOINT_REWRITE_RATIO = 1.5

_SUMMARIZE_SYSTEM = """你是一个上下文压缩助手。读一段用户与助手的对话，按下面**固定的九个标题**、**严格按此顺序**输出结构化摘要。不要续写对话，不要回答对话里的任何问题，只输出摘要正文。

标题（一个都不能少，没有内容就写 (none)）：
1. 目标 —— 这段对话想达成什么
2. 待办请求 —— 每个尚未完整回答或完成的请求，**引用其原话**
3. 进行中 —— 压缩发生时正在做的工作
4. 下一步 —— 接下来该做什么
5. 已完成 —— 已经做完的事
6. 已定决策 —— 做出的选择及其理由
7. 约束与偏好 —— 对话中声明的每条规则、偏好或限制，注明来源
8. 精确标识符 —— 文件路径、命令、URL、ID、名称、数字、报错信息，**逐字照抄**
9. 未核实内容 —— 尚未有人验证的说法、猜测或结果

规则：
- 每条消息前面有 `[月-日 时:分]`，遇到"昨天""上周""刚才"等相对时间，换算成绝对日期写进摘要（例如"9 月 24 日改过方案"）。摘要会被用在很久以后，相对时间等于没有信息。
- 只记录**最新状态**：后来的消息完成、改变或取消了某事，就只写最新那条，不要保留已被覆盖的旧状态。
- 不要编造片段里没有的信息；不要复述寒暄；不要评论；不要输出"以上是摘要"之类的话。
- 用简体中文，条目式，尽量紧凑。预算约 6000 token，超太多会被要求重写。"""

_MERGE_SYSTEM = """你在把新摘要合并进**已有的 checkpoint**。按固定的九个标题输出合并后的 checkpoint：

1. 目标 / 2. 待办请求 / 3. 进行中 / 4. 下一步 / 5. 已完成 / 6. 已定决策 / 7. 约束与偏好 / 8. 精确标识符 / 9. 未核实内容

合并规则（逐条照做）：
- **未变的内容逐字保留**，不要改写措辞；
- 已完成的事项移到「已完成」；
- 新增的内容加进对应标题；
- 后来消息取消或覆盖了旧内容，只保留最新状态；
- 超过预算时，**优先删掉「已完成」里最旧的内容**；
- 没有内容的标题写 (none)，一个标题都不能少；
- 时间一律绝对日期，不保留"昨天/上周"这类说法。
不要评论，直接输出 checkpoint 正文，用简体中文。"""


def render_transcript(messages: list[Message]) -> str:









    lines: list[str] = []
    for message in messages:
        stamp = f"[{format_message_time(message.created_at)}] " if message.created_at else ""
        if message.role == "tool":
            lines.append(f"{stamp}[工具结果 {message.name or ''}] {message.content}")
            continue
        if message.role == "assistant":
            if message.content:
                lines.append(f"{stamp}[助手] {message.content}")
            for call in message.tool_calls or []:
                lines.append(f"{stamp}[助手调用工具] {call.name}({call.raw_arguments or call.arguments})")
            continue
        if message.role == "system":
            
            
            continue
        lines.append(f"{stamp}[用户] {message.content}")
    return "\n".join(lines)










_FACTORY_PATTERNS = (
    _re.compile(r"(?:文件|路径)\s*[:：]\s*([^\s，。；]+)"),
    _re.compile(r"(\b[a-zA-Z0-9_./\\-]{6,}\b)"),
    _re.compile(r"(\b(?:error|failed|exception|timeout)\b[^\n]{0,120})", _re.I),
)


def deterministic_checkpoint(messages: list[Message], *, max_chars: int = 6000) -> str:





    asks: list[str] = []
    constraints: list[str] = []
    identifiers: list[str] = []
    unverified: list[str] = []
    for message in messages:
        if message.role == "system":
            continue
        text = (message.content or "").strip()
        if not text:
            continue
        for pattern in _FACTORY_PATTERNS:
            for match in pattern.findall(text):
                value = match if isinstance(match, str) else str(match[0])
                value = value.strip()
                if value and 4 <= len(value) <= 200 and value not in identifiers:
                    identifiers.append(value)
        if message.role == "user":
            line = text[:300]
            if any(k in line for k in ("要", "必须", "不要", "不能", "应该", "要求")):
                if line not in constraints:
                    constraints.append(line)
            elif line not in asks:
                asks.append(line)
        elif message.role == "assistant" and ("可能" in text or "不确定" in text or "猜测" in text):
            unverified.append(text[:200])

    def section(items: list[str], limit: int = 800) -> str:
        if not items:
            return "(none)"
        joined = "\n".join(f"- {item}" for item in items)
        return joined[:limit]

    result = (
        "## 目标\n(none)\n"
        f"## 待办请求\n{section(asks)}\n"
        "## 进行中\n(none)\n"
        "## 下一步\n(none)\n"
        "## 已完成\n(none)\n"
        "## 已定决策\n(none)\n"
        f"## 约束与偏好\n{section(constraints)}\n"
        f"## 精确标识符\n{section(identifiers, 2000)}\n"
        f"## 未核实内容\n{section(unverified)}\n"
    )
    return result[:max_chars]


class ContextGuard:


    def __init__(self, policy: ContextPolicy | None = None) -> None:
        self.policy = policy or ContextPolicy()

    
    
    
    def usage_ratio(self, memory: MemoryManager, token_limit: int) -> float:












        if token_limit <= 0:
            return 0.0
        return memory.estimated_tokens() / token_limit

    def should_compress(self, memory: MemoryManager, token_limit: int) -> bool:






        if token_limit <= 0:
            return False
        start, end = memory.compressible_range(keep_recent=self.policy.keep_recent)
        if end <= start:
            return False
        used = MemoryManager._estimate_tokens(memory.messages[start:end])
        
        
        openclaw_limit = min(token_limit * 0.85, token_limit - self.policy.reserve_tokens)
        effective_limit = min(token_limit * self.policy.compress_threshold, openclaw_limit)
        return used >= effective_limit

    def check(self, memory: MemoryManager, token_limit: int) -> None:






        budget = token_limit - self.policy.reserve_tokens
        if budget <= 0:
            return
        used = memory.context_tokens()
        if used > budget:
            raise ContextOverflowError(
                f"上下文用量 {used} token 已超过模型可用窗口 {budget} token，正在压缩历史。",
                detail={"used": used, "budget": budget},
            )

    
    
    
    async def compress(
        self,
        llm: BaseLLM,
        memory: MemoryManager,
        *,
        token_limit: int,
    ) -> bool:





        start, end = memory.compressible_range(keep_recent=self.policy.keep_recent)
        if end <= start:
            return False

        target = memory.messages[start:end]
        
        
        fallback_used = False
        try:
            summary = await self._summarize(llm, target, token_limit=token_limit)
        except TimeoutError:
            logger.warning(
                "上下文压缩超时（单次上限 %.0fs），改用确定性摘要兜底",
                self.SUMMARIZE_CALL_TIMEOUT,
            )
            summary = deterministic_checkpoint(target)
            fallback_used = True
        except LLMError as exc:
            logger.warning("上下文压缩失败（%s），改用确定性摘要兜底", exc)
            summary = deterministic_checkpoint(target)
            fallback_used = True
        except Exception as exc:  
            logger.warning("上下文压缩意外错误（%s），改用确定性摘要兜底", exc)
            summary = deterministic_checkpoint(target)
            fallback_used = True

        if not summary:
            
            return False
        if fallback_used:
            
            memory.set_summary(summary, end)
            logger.info(
                "上下文已用确定性摘要压缩：%s 条 -> %s 字（无需模型）",
                end - start,
                len(summary),
            )
            return True

        
        
        if memory.summary:
            summary = await self._safe_merge(llm, [memory.summary, summary])

        
        
        
        
        
        
        
        
        
        
        
        
        
        
        memory.set_summary(summary, end)
        logger.info(
            "上下文已压缩：%s 条消息 -> 摘要 %s 字（用量占比 %.0f%%）",
            end - start,
            len(summary),
            self.usage_ratio(memory, token_limit) * 100,
        )
        return True

    async def _summarize(
        self,
        llm: BaseLLM,
        messages: list[Message],
        *,
        token_limit: int,
    ) -> str:
        budget = min(self.policy.summarize_budget_tokens, max(token_limit // 2, 1000))
        partials: list[str] = []
        for batch in self._batch(messages, budget):
            transcript = render_transcript(batch)
            if not transcript.strip():
                continue
            text = await self._call(llm, _SUMMARIZE_SYSTEM, transcript)
            if text:
                partials.append(text)

        if not partials:
            return ""
        result = partials[0] if len(partials) == 1 else await self._safe_merge(llm, partials)

        
        
        hard_chars = int(CHECKPOINT_BUDGET_TOKENS / 0.5 * CHECKPOINT_REWRITE_RATIO)
        if len(result) > hard_chars:
            logger.warning(
                "checkpoint 超预算（%s 字符 > %s），按 OpenClaw 规则重写一次",
                len(result),
                hard_chars,
            )
            retry = await self._call(
                llm,
                _SUMMARIZE_SYSTEM,
                result[:hard_chars] + "\n\n上面的摘要超过预算，请压缩到预算内重写，保留九段结构与所有精确标识符。",
            )
            if retry:
                result = retry
        return result

    async def _safe_merge(self, llm: BaseLLM, partials: list[str]) -> str:

        try:
            merged = await self._call(llm, _MERGE_SYSTEM, "\n\n---\n\n".join(partials))
            return merged or "\n".join(partials)
        except Exception as exc:  
            logger.warning("摘要合并失败，改为直接拼接: %s", exc)
            return "\n".join(partials)

    
    
    
    SUMMARIZE_CALL_TIMEOUT = 300.0

    @staticmethod
    async def _call(llm: BaseLLM, system: str, payload: str) -> str:
        import asyncio as _asyncio

        response = await _asyncio.wait_for(
            llm.chat(
            [
                Message(role="system", content=system),
                Message(role="user", content=payload),
            ],
            None,
            
            temperature=0.2,
            ),
            ContextGuard.SUMMARIZE_CALL_TIMEOUT,
        )
        return (response.content or "").strip()

    def _batch(self, messages: list[Message], budget: int) -> list[list[Message]]:






        batches: list[list[Message]] = []
        current: list[Message] = []
        used = 0

        for message in messages:
            size = MemoryManager._estimate_tokens([message])
            if current and used + size > budget:
                
                
                
                
                carry: list[Message] = []
                while (
                    len(current) > 1
                    and current[-1].role == "assistant"
                    and current[-1].tool_calls
                ):
                    carry.insert(0, current.pop())
                batches.append(current)
                current = carry
                used = sum(MemoryManager._estimate_tokens([m]) for m in current)
            current.append(message)
            used += size

        if current:
            batches.append(current)
        return batches
