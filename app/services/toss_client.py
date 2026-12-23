"""토스 쉐어링크 URL 검증, subTag 규격화 및 Phase 2 Open API 클라이언트."""

from __future__ import annotations

import re
from datetime import datetime
from urllib.parse import urlparse

import httpx

from app.config import settings

TOSS_ALLOWED_HOST_SUFFIXES = (
    "toss.im",
    "toss.me",
    "toss.shopping",
    "tosspayments.com",
)

# 토스 쉐어링크 Open API subTagId 규칙: 1~64자, 영문 대소문자/숫자/-/_/.
SUB_TAG_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def validate_sharelink_url(url: str) -> tuple[bool, bool, str]:
    """쉐어링크 URL 유효성을 검사한다.

    Returns:
        (is_valid_http_url, is_toss_domain, message)
    """
    cleaned = (url or "").strip()
    if not cleaned:
        return False, False, "쉐어링크 URL이 비어 있습니다."

    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return False, False, "올바른 https:// 형식의 URL을 입력해 주세요."

    host = (parsed.hostname or "").lower()
    is_toss = any(host == suffix or host.endswith(f".{suffix}") for suffix in TOSS_ALLOWED_HOST_SUFFIXES)
    if not is_toss:
        return (
            True,
            False,
            f"유효한 URL이지만 토스 도메인(toss.im 등)이 아닙니다 ({host}). 공개용 쉐어링크가 맞는지 확인하세요.",
        )

    return True, True, "유효한 토스 쉐어링크 도메인입니다."


def sanitize_sub_tag(raw: str | None, fallback_prefix: str = "naver") -> str:
    """토스 쉐어링크 Open API subTagId 규칙([A-Za-z0-9._-], 1~64자)에 맞게 정규화한다."""
    candidate = (raw or "").strip()
    if candidate:
        cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", candidate).strip("._-")
        if cleaned:
            return cleaned[:64]

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    prefix = re.sub(r"[^A-Za-z0-9._-]+", "_", fallback_prefix).strip("._-") or "naver"
    return f"{prefix}_{stamp}"[:64]


def is_valid_sub_tag(sub_tag: str) -> bool:
    return bool(SUB_TAG_PATTERN.match(sub_tag or ""))


class TossShareLinkClient:
    """Phase 2: 토스 쉐어링크 Open API 연동용 클라이언트 스켈레톤.

    토스 쉐어링크 크리에이터 어드민에서 발급받은 Access Key / Secret Key를
    .env에 설정하면 subTag 등록 및 실적 조회 기능으로 확장할 수 있습니다.
    """

    def __init__(
        self,
        access_key: str | None = None,
        secret_key: str | None = None,
        base_url: str | None = None,
    ) -> None:
        self.access_key = access_key if access_key is not None else settings.toss_access_key
        self.secret_key = secret_key if secret_key is not None else settings.toss_secret_key
        self.base_url = (base_url or settings.toss_openapi_base_url).rstrip("/")

    @property
    def is_configured(self) -> bool:
        return bool(self.access_key and self.secret_key)

    async def create_sub_tags(self, sub_tags: list[dict[str, str]]) -> dict:
        """POST /openapi/sub-tags/create (최대 100건)."""
        if not self.is_configured:
            raise RuntimeError(
                "TOSS_ACCESS_KEY와 TOSS_SECRET_KEY가 설정되어 있지 않습니다. (.env 파일 확인)"
            )
        if not (1 <= len(sub_tags) <= 100):
            raise ValueError("subTags는 한 번에 1~100건만 등록할 수 있습니다.")

        for item in sub_tags:
            sub_tag_id = item.get("subTagId", "")
            if not is_valid_sub_tag(sub_tag_id):
                raise ValueError(f"유효하지 않은 subTagId 형식입니다: {sub_tag_id!r}")

        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{self.base_url}/sub-tags/create",
                headers={
                    "X-Toss-Access-Key": self.access_key,
                    "X-Toss-Secret-Key": self.secret_key,
                    "Content-Type": "application/json",
                },
                json={"subTags": sub_tags},
            )
            resp.raise_for_status()
            return resp.json()
