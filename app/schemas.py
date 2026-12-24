"""Pydantic 데이터 스키마 정의."""

from typing import Literal
from pydantic import BaseModel, Field


class PhotoSection(BaseModel):
    image_index: int = Field(ge=1, description="업로드된 사진 번호 (1부터 시작)")
    subheading: str = Field(description="해당 사진 구간의 소제목")
    caption: str = Field(description="사진 바로 아래 들어갈 짧은 설명 캡션")
    alt_text: str = Field(description="이미지 대체 텍스트 (SEO/접근성용)")
    body_paragraphs: list[str] = Field(
        default_factory=list,
        description="모바일 가독성을 고려한 1~2문장 단위 짧은 문단 목록",
    )


class FAQItem(BaseModel):
    question: str = Field(description="구매 전 소비자가 궁금해할 질문")
    answer: str = Field(description="사실과 사용자 메모에 기반한 솔직한 답변")


class GeneratedBlogContent(BaseModel):
    title_candidates: list[str] = Field(
        description="네이버 검색 노출을 고려한 서로 다른 스타일의 제목 후보 3개"
    )
    selected_title: str = Field(description="가장 추천하는 대표 제목 1개")
    summary_quote: str = Field(description="포스팅 상단 인용구에 넣을 핵심 한 줄 요약")
    intro_paragraphs: list[str] = Field(
        description="공감 및 구매/관심 계기를 다루는 도입부 문단 2~3개"
    )
    photo_sections: list[PhotoSection] = Field(
        description="업로드한 각 사진에 대응하는 상세 리뷰 섹션"
    )
    pros: list[str] = Field(description="사진과 메모에서 확인된 장점 3~4개")
    cons: list[str] = Field(description="아쉬운 점 또는 구매 전 고려할 점 2~3개")
    recommended_for: list[str] = Field(description="이 상품을 추천할 만한 대상 2~3개")
    faqs: list[FAQItem] = Field(description="구매 전 체크포인트 FAQ 2~3개")
    closing_paragraphs: list[str] = Field(
        description="자연스러운 마무리와 토스쇼핑 확인 유도 문단 1~2개"
    )
    cta_label: str = Field(description="쉐어링크 클릭 유도 문구")
    tags: list[str] = Field(description="네이버 블로그 추천 태그 10~12개 (# 기호 제외)")
    threads_post: str = Field(
        description="블로그 초기 유입을 위한 스레드/SNS 짧은 홍보 문구 (3~5줄)"
    )
    needs_user_check: list[str] = Field(
        default_factory=list,
        description="발행 전 사용자가 직접 사실 확인하거나 경험을 보완해야 할 항목",
    )


class UploadedImageInfo(BaseModel):
    index: int
    filename: str
    original_name: str
    url: str
    width: int
    height: int
    size_kb: float


class ComplianceCheckItem(BaseModel):
    key: str
    label: str
    passed: bool
    level: Literal["ok", "warn", "error"]
    message: str


class ComplianceReport(BaseModel):
    score: int = Field(ge=0, le=100)
    ready_to_publish: bool
    checks: list[ComplianceCheckItem]
    char_count: int
    estimated_read_seconds: int


class RenderedOutputs(BaseModel):
    preview_html: str
    smarteditor_html: str
    smarteditor_html_no_placeholders: str
    plain_text: str
    tags_comma: str
    hashtags_space: str


class PostRecord(BaseModel):
    id: str
    created_at: str
    updated_at: str
    product_name: str
    category: str
    price_text: str
    tone: str
    sharelink_url: str
    sub_tag: str
    user_memo: str
    disclosure_text: str
    ai_provider: str
    main_keyword: str = ""
    sub_keywords: list[str] = Field(default_factory=list)
    search_intent: str = ""
    images: list[UploadedImageInfo]
    content: GeneratedBlogContent
    selected_title: str
    status: Literal["draft", "published"] = "draft"
    published_url: str = ""
    rendered: RenderedOutputs | None = None
    compliance: ComplianceReport | None = None


class PostSummary(BaseModel):
    id: str
    created_at: str
    updated_at: str
    product_name: str
    selected_title: str
    category: str
    sub_tag: str
    ai_provider: str
    status: Literal["draft", "published"]
    published_url: str
    image_count: int
    thumbnail_url: str = ""


class PostUpdateRequest(BaseModel):
    selected_title: str | None = None
    sharelink_url: str | None = None
    sub_tag: str | None = None
    disclosure_text: str | None = None
    main_keyword: str | None = None
    sub_keywords: list[str] | None = None
    search_intent: str | None = None
    status: Literal["draft", "published"] | None = None
    published_url: str | None = None
    content: GeneratedBlogContent | None = None


class PreparedPromptResponse(BaseModel):
    prompt_text: str
    main_keyword: str
    sub_keywords: list[str]
    image_count: int
    ai_shortcuts: list[dict[str, str]]
