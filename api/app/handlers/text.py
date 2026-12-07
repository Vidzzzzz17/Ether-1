import base64, json, re, uuid
import httpx
from ..config import get_settings
from ..identity import system_identity
from ..schemas import Artifact

SYSTEM = "Follow the task exactly. Return ONLY valid JSON with keys reply (string) and artifacts (array). Artifacts may have type (text|code|document), title, content, and optional language. Create a code artifact when the task asks for code. Do not wrap JSON in markdown fences."

class ModelUnavailable(RuntimeError):
    def __init__(self, status: int, message: str, retry_after: str | None = None):
        super().__init__(message)
        self.status = status
        self.retry_after = retry_after


async def generate_text(prompt: str, history: list[dict] | None = None, image: tuple[bytes, str] | None = None, model: str | None = None) -> tuple[str, list[Artifact]]:
    settings = get_settings()
    model_id = model or settings.text_model
    messages = [{"role": "system", "content": f"{system_identity(model_id)} {SYSTEM}"}]
    for item in (history or [])[-12:]:
        if item.get("role") in ("user", "assistant") and isinstance(item.get("content"), str): messages.append({"role": item["role"], "content": item["content"][:8000]})
    user_content: str | list[dict] = prompt
    if image:
        encoded = base64.b64encode(image[0]).decode("ascii")
        user_content = [{"type":"text","text":prompt or "Describe this image."},{"type":"image_url","image_url":{"url":f"data:{image[1]};base64,{encoded}"}}]
    messages.append({"role":"user","content":user_content})
    try:
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            response = await client.post(settings.completion_url, headers=settings.model_headers, json={
                "model": model_id, "messages": messages, "temperature": 0.4,
                "max_tokens": settings.llm_max_output_tokens,
            })
            if response.status_code == 429:
                retry_after = response.headers.get("retry-after", "")
                raise ModelUnavailable(429, "The hosted model is busy. Try again shortly.", retry_after if retry_after.isdecimal() else "60")
            response.raise_for_status()
            raw = response.json()["choices"][0]["message"]["content"]
            if not isinstance(raw, str) or not raw.strip():
                raise ValueError("No model text")
    except httpx.TimeoutException as exc:
        raise ModelUnavailable(504, "The hosted model took too long to answer. Try again.") from exc
    except (httpx.HTTPError, KeyError, IndexError, ValueError, TypeError) as exc:
        raise ModelUnavailable(502, "The hosted model didn't return an answer. Check the configured provider.") from exc
    try:
        payload=json.loads(re.sub(r"^```(?:json)?\s*|\s*```$","",raw.strip(),flags=re.I)); reply=str(payload.get("reply","")); artifacts=[]
        for item in payload.get("artifacts",[])[:6]:
            if item.get("type") in ("text","code","document"):
                artifacts.append(Artifact(id=str(uuid.uuid4()),type=item["type"],title=str(item.get("title","Untitled"))[:120],content=str(item.get("content",""))[:50000],language=item.get("language")))
        return reply or raw,artifacts
    except (json.JSONDecodeError,AttributeError,TypeError): return raw,[]
