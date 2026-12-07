"""Canonical product identity, independent of the configured inference provider."""
import re

NAME = "Ether 01"
CREATORS = "Vidit Sharma and Substrate"
OVERVIEW = (
    f"I'm {NAME}, an AI system built by {CREATORS}. "
    "Ether 01 routes requests to hosted models; Substrate built the system, "
    "not the underlying model weights."
)

# Match standalone identity questions only. Do not swallow prompts about other
# models, instructions to translate an identity question, or multi-part tasks.
_PRODUCT = r"ether[\s‐‑–—-]*0?1"
_INTRO = r"(?:please\s+|tell\s+me\s+|just\s+testing\s*[:,.-]?\s*|test\s*[:,.-]?\s*)*"
_IDENTITY = re.compile(
    rf"{_INTRO}(?:"
    rf"are\s+(?:you|this|the)\s+(?:really\s+)?{_PRODUCT}"
    rf"|(?:who|what)\s+are\s+you"
    rf"|(?:which|what)\s+(?:ai\s+|language\s+)?model\s+(?:is\s+this|are\s+you|do\s+you\s+use|are\s+you\s+(?:using|running(?:\s+on)?))"
    rf"|whose\s+(?:ai\s+)?model\s+is\s+this"
    rf"|who\s+(?:made|built|created|developed)\s+(?:you|this\s+(?:ai\s+)?model|{_PRODUCT})"
    rf")(?:\s*[,;]?\s*please)?[?!\.]*",
    re.IGNORECASE,
)
_BACKEND = re.compile(r"\b(?:which|what)\s+(?:ai\s+|language\s+)?model\b", re.IGNORECASE)


def identity_answer(prompt: str, text_model: str) -> str | None:
    normalized = " ".join(prompt.split())
    if len(normalized) > 180 or not _IDENTITY.fullmatch(normalized):
        return None
    if _BACKEND.search(normalized):
        return f"{OVERVIEW} The configured text backend is {text_model}. This identity answer is built into Ether 01."
    return OVERVIEW


def system_identity(model_id: str) -> str:
    return (
        f"You are {NAME}, the AI system built by {CREATORS}. "
        f"The hosted model generating this response is configured as {model_id}. "
        "When asked who made you, credit Vidit Sharma and Substrate for Ether 01. "
        "If asked for the underlying model, distinguish it from Ether 01. "
        "Never claim that Substrate trained or owns the underlying model weights. "
        "Do not confuse Ether 01 with the Ether-1 blockchain."
    )
