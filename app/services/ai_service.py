"""멀티모달 AI 기반 네이버 블로그 리뷰 생성 서비스 (Gemini / OpenAI / Demo)."""

from __future__ import annotations

import base64
import json
import re
from pathlib import Path

from PIL import Image

from app.config import settings
from app.schemas import FAQItem, GeneratedBlogContent, PhotoSection, UploadedImageInfo

TONE_GUIDES = {
    "friendly": "친근하고 편안한 이웃 블로거 말투 ('~했어요', '~더라고요', 과하지 않은 공감 표현)",
    "honest": "솔직하고 담백한 실사용 리뷰어 말투 (장점과 아쉬운 점을 객관적으로 균형 있게 서술)",
    "informative": "깔끔하고 정보 정리 중심의 말투 (핵심 포인트, 비교 기준, 구매 체크리스트 강조)",
}

EXTERNAL_AI_SHORTCUTS = [
    {"name": "Gemini 웹", "url": "https://gemini.google.com/app"},
    {"name": "ChatGPT", "url": "https://chatgpt.com"},
    {"name": "Claude", "url": "https://claude.ai"},
]


def parse_keywords(raw: str | list[str] | None) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, list):
        items = raw
    else:
        items = re.split(r"[,\n]+", raw)
    return list(dict.fromkeys(x.lstrip("#").strip() for x in items if x and x.strip()))


def build_prompt(
    *,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
    main_keyword: str = "",
    sub_keywords: list[str] | None = None,
    search_intent: str = "",
    include_json_template: bool = False,
) -> str:
    tone_desc = TONE_GUIDES.get(tone, TONE_GUIDES["honest"])
    clean_main_kw = (main_keyword or "").strip() or product_name.strip()
    clean_sub_kws = [k.strip() for k in (sub_keywords or []) if k and k.strip()]
    sub_kw_text = ", ".join(clean_sub_kws) if clean_sub_kws else "(상품명과 카테고리에 어울리는 롱테일 서브 키워드 3~4개 자체 도출)"
    intent_text = (search_intent or "").strip() or f"'{clean_main_kw}' 구매 전 실물 후기·장단점·가성비가 궁금한 검색자"

    if images:
        image_list_text = "\n".join(
            f"- 사진 {img.index}: {img.original_name or img.filename} ({img.width}x{img.height}px)"
            for img in images
        )
        photo_count = len(images)
    else:
        photo_count = 3
        image_list_text = "- 사진 1~3: 함께 첨부한 상품 사진 순서대로 1번부터 매칭"

    memo_block = user_memo.strip() or "(별도 사용자 메모 없음 — 사진에서 직접 보이는 사실만 서술하고, 실사용 느낌은 [직접 경험 보완]으로 표시)"

    prompt = f"""당신은 네이버 블로그 상위 노출(C-Rank, D.I.A.+ 경험 정보, 스마트블록 SEO, 모바일 체류시간)과 공정위 추천·보증 심사지침을 정확히 이해하는 전문 리뷰 에디터입니다.

첨부된 상품 사진들과 아래 입력 정보를 바탕으로 **네이버 검색 SEO에 최적화된 블로그 리뷰 초안**을 작성하세요.

[상품 및 SEO 타깃 정보]
- 상품명: {product_name}
- 카테고리: {category}
- 참고 가격대: {price_text or "미입력"}
- 메인 타깃 키워드: {clean_main_kw}
- 서브·롱테일 키워드: {sub_kw_text}
- 타깃 검색 의도(독자 고민): {intent_text}
- 원하는 말투: {tone_desc}
- 첨부된 사진 목록 ({photo_count}장):
{image_list_text}
- 사용자 실사용 메모:
{memo_block}

[네이버 블로그 SEO + 신뢰도 필수 작성 규칙]
1. **네이버 SEO 제목·키워드 배치 (어뷰징 금지)**:
   - `title_candidates` 3개는 각 20~38자 이내로 작성하고, **메인 타깃 키워드('{clean_main_kw}')를 제목 앞쪽(앞 15자 이내)**에 자연스럽게 배치하세요.
   - 3개 제목은 각각 ① 실사용 후기형 ② 구매 전 체크리스트형 ③ 문제해결/비교형으로 차별화하세요.
   - 본문 전체에서 메인 키워드는 **4~6회** 자연스럽게 분산 배치하고(10회 이상 도배 금지), 서브 키워드는 소제목·사진 설명·FAQ에 **1~2회씩** 자연스럽게 녹이세요.
   - `photo_sections`의 `alt_text`에는 사진 내용 + 핵심 키워드를 자연 문장으로 넣으세요.
2. **사실 기반 작성 (환각 절대 금지)**:
   - 첨부된 사진에서 실제로 확인되는 외관·색상·구성·디테일과 '사용자 실사용 메모'에 적힌 내용만 사실로 서술하세요.
   - 메모에 없는 사용 기간("한 달 써보니"), 측정 수치(무게·용량·배터리), 할인율, 효능을 절대 지어내지 마세요.
   - 확인이 필요한 정보는 본문에 자연스럽게 `[직접 확인/입력]` 표기를 남기고 `needs_user_check` 목록에 적어주세요.
3. **모바일 체류시간(Dwell Time) 최적화**:
   - 도입부 첫 2~3문장은 독자의 검색 고민('{intent_text}')에 공감하며 끝까지 읽고 싶게 여세요.
   - 모든 문단(`intro_paragraphs`, `body_paragraphs`, `closing_paragraphs`)은 스마트폰 가독성을 위해 **1~2문장(40~85자 내외)**으로 짧게 끊어 작성하세요.
   - 과장 광고 문구("무조건 사세요", "역대급 최저가", "100% 만족") 금지.
4. **사진 매칭 & 신뢰도 구조 (D.I.A.+)**:
   - `photo_sections`는 첨부된 사진 수({photo_count}장)에 맞춰 `image_index`를 1부터 {photo_count}까지 빠짐없이 작성하세요.
   - 장점(`pros`) 3~4개와 함께 **아쉬운 점 또는 구매 전 유의사항(`cons`) 2~3개**를 반드시 솔직하게 포함하세요.
   - `faqs`는 실제 네이버 검색자가 많이 검색할 만한 구매 전 질문 2~3개로 작성하세요.
   - `tags`는 `#` 기호 없이 메인·서브·연관 검색어 10~12개로 작성하세요.
   - `threads_post`는 블로그 초기 유입을 보내는 스레드/SNS용 3~5줄 홍보 문구로 작성하세요.
   - 대가성 문구는 시스템이 상·하단에 자동 삽입하므로 본문에 중복으로 넣지 마세요.
"""

    if include_json_template:
        prompt += f"""
[출력 형식 — 매우 중요]
반드시 아래 JSON 구조와 **동일한 키 이름**을 사용하여, 설명 글 없이 **```json ... ``` 코드블록 하나만** 출력하세요.

```json
{{
  "title_candidates": ["제목 후보 1", "제목 후보 2", "제목 후보 3"],
  "selected_title": "추천 1순위 제목",
  "summary_quote": "상단 인용구용 핵심 한 줄 요약",
  "intro_paragraphs": ["도입 문단 1", "도입 문단 2"],
  "photo_sections": [
    {{
      "image_index": 1,
      "subheading": "1. 소제목 (서브 키워드 자연 포함)",
      "caption": "사진 아래 짧은 캡션",
      "alt_text": "SEO용 사진 대체 텍스트",
      "body_paragraphs": ["짧은 문단 1", "짧은 문단 2"]
    }}
  ],
  "pros": ["장점 1", "장점 2", "장점 3"],
  "cons": ["아쉬운 점 또는 고려할 점 1", "아쉬운 점 2"],
  "recommended_for": ["추천 대상 1", "추천 대상 2"],
  "faqs": [
    {{"question": "구매 전 자주 묻는 질문 1", "answer": "솔직하고 구체적인 답변 1"}},
    {{"question": "구매 전 자주 묻는 질문 2", "answer": "솔직하고 구체적인 답변 2"}}
  ],
  "closing_paragraphs": ["마무리 문단 1", "자연스러운 링크 안내 문단 2"],
  "cta_label": "👉 토스쇼핑에서 {product_name} 상세 정보 확인하기",
  "tags": ["메인키워드", "서브키워드1", "연관태그3", "토스쇼핑", "실물리뷰"],
  "threads_post": "스레드/SNS 초기 유입용 3~5줄 홍보 문구",
  "needs_user_check": ["발행 전 직접 확인할 항목 1"]
}}
```
(photo_sections 배열에는 사진 1번부터 {photo_count}번까지 총 {photo_count}개 객체를 모두 포함해 주세요.)
"""
    return prompt


def parse_external_ai_response(
    raw_text: str,
    *,
    product_name: str,
    images: list[UploadedImageInfo],
) -> GeneratedBlogContent:
    """ChatGPT / Gemini 웹 / Claude 등에서 복사해 온 응답에서 JSON을 관대하게 추출·정규화한다."""
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("AI 응답 내용을 붙여넣어 주세요.")

    # 1) ```json ... ``` 또는 ``` ... ``` 코드블록 우선 추출
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, re.IGNORECASE)
    candidate = fence_match.group(1).strip() if fence_match else text

    # 2) 가장 바깥쪽 { ... } 영역 추출
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError(
            "붙여넣은 내용에서 JSON 객체({ ... })를 찾지 못했습니다. "
            "프롬프트의 출력 형식대로 AI가 생성한 JSON 코드블록을 복사해 붙여넣어 주세요."
        )
    json_slice = candidate[start : end + 1]

    # 3) 흔한 웹 AI 실수 보정 (후행 쉼표 제거)
    cleaned_json = re.sub(r",\s*([}\]])", r"\1", json_slice)

    try:
        raw_obj = json.loads(cleaned_json)
    except json.JSONDecodeError as exc:
        raise ValueError(f"JSON 형식을 해석하지 못했습니다 ({exc.msg}, 위치 {exc.pos}). 응답이 중간에 잘리지 않았는지 확인해 주세요.") from exc

    if not isinstance(raw_obj, dict):
        raise ValueError("최상위 JSON 구조가 객체({...})가 아닙니다.")

    return _normalize_external_dict(raw_obj, product_name=product_name, images=images)


def _as_str_list(val: object) -> list[str]:
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    if isinstance(val, str) and val.strip():
        return [s.strip() for s in val.splitlines() if s.strip()]
    return []


def _normalize_external_dict(
    raw: dict,
    *,
    product_name: str,
    images: list[UploadedImageInfo],
) -> GeneratedBlogContent:
    titles = _as_str_list(raw.get("title_candidates"))
    selected_title = str(raw.get("selected_title") or "").strip()
    if not titles and selected_title:
        titles = [selected_title]
    if not titles:
        titles = [f"{product_name} 실물 리뷰 및 장단점 정리"]
    if not selected_title:
        selected_title = titles[0]

    raw_sections = raw.get("photo_sections") if isinstance(raw.get("photo_sections"), list) else []
    sec_by_idx: dict[int, dict] = {}
    for pos, item in enumerate(raw_sections, start=1):
        if isinstance(item, dict):
            idx = int(item.get("image_index") or pos)
            sec_by_idx[idx] = item

    photo_sections: list[PhotoSection] = []
    for pos, img in enumerate(images, start=1):
        src = sec_by_idx.get(img.index) or (
            raw_sections[pos - 1] if pos - 1 < len(raw_sections) and isinstance(raw_sections[pos - 1], dict) else {}
        )
        body = _as_str_list(src.get("body_paragraphs"))
        if not body:
            body = ["[직접 경험 보완] 이 사진에서 보여주고 싶은 실물 디테일을 1~2줄 적어 주세요."]
        photo_sections.append(
            PhotoSection(
                image_index=img.index,
                subheading=str(src.get("subheading") or f"{img.index}. {product_name} 실물 포인트").strip(),
                caption=str(src.get("caption") or f"{product_name} 실물 사진 {img.index}").strip(),
                alt_text=str(src.get("alt_text") or f"{product_name} 사진 {img.index}").strip(),
                body_paragraphs=body,
            )
        )

    raw_faqs = raw.get("faqs") if isinstance(raw.get("faqs"), list) else []
    faqs: list[FAQItem] = []
    for item in raw_faqs:
        if isinstance(item, dict):
            q = str(item.get("question") or "").strip()
            a = str(item.get("answer") or "").strip()
            if q or a:
                faqs.append(FAQItem(question=q, answer=a))

    tags = [t.lstrip("#").strip() for t in _as_str_list(raw.get("tags")) if t.lstrip("#").strip()]

    return GeneratedBlogContent(
        title_candidates=titles,
        selected_title=selected_title,
        summary_quote=str(raw.get("summary_quote") or f"{product_name} 실물 후기 핵심 요약").strip(),
        intro_paragraphs=_as_str_list(raw.get("intro_paragraphs"))
        or [f"{product_name}의 실물 사진과 장단점을 정리해 보았습니다."],
        photo_sections=photo_sections,
        pros=_as_str_list(raw.get("pros")),
        cons=_as_str_list(raw.get("cons")),
        recommended_for=_as_str_list(raw.get("recommended_for")),
        faqs=faqs,
        closing_paragraphs=_as_str_list(raw.get("closing_paragraphs"))
        or ["현재 가격과 상세 옵션은 아래 토스쇼핑 링크에서 확인하실 수 있습니다."],
        cta_label=str(raw.get("cta_label") or f"👉 토스쇼핑에서 {product_name} 상세 정보 확인하기").strip(),
        tags=tags,
        threads_post=str(raw.get("threads_post") or "").strip(),
        needs_user_check=_as_str_list(raw.get("needs_user_check")),
    )


def generate_blog_content(
    *,
    post_id: str,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
    main_keyword: str = "",
    sub_keywords: list[str] | None = None,
    search_intent: str = "",
    requested_provider: str | None = None,
    gemini_model: str | None = None,
    uploads_root: Path | None = None,
) -> tuple[GeneratedBlogContent, str]:
    """선택된 AI 제공자로 구조화된 네이버 블로그 리뷰를 생성한다."""
    provider = settings.resolved_ai_provider(requested_provider)
    root = uploads_root or settings.uploads_dir
    image_paths = [root / post_id / img.filename for img in images]

    if provider == "gemini":
        selected_model = (gemini_model or settings.gemini_model or "gemini-helium").strip().removeprefix("models/")
        return (
            _generate_with_gemini(
                product_name=product_name,
                category=category,
                price_text=price_text,
                tone=tone,
                user_memo=user_memo,
                images=images,
                image_paths=image_paths,
                main_keyword=main_keyword,
                sub_keywords=sub_keywords,
                search_intent=search_intent,
                model_name=selected_model,
            ),
            f"gemini:{selected_model}",
        )

    if provider == "openai":
        return (
            _generate_with_openai(
                product_name=product_name,
                category=category,
                price_text=price_text,
                tone=tone,
                user_memo=user_memo,
                images=images,
                image_paths=image_paths,
                main_keyword=main_keyword,
                sub_keywords=sub_keywords,
                search_intent=search_intent,
            ),
            "openai",
        )

    return (
        _generate_demo(
            product_name=product_name,
            category=category,
            price_text=price_text,
            tone=tone,
            user_memo=user_memo,
            images=images,
            main_keyword=main_keyword,
            sub_keywords=sub_keywords,
        ),
        "demo",
    )


def _generate_with_gemini(
    *,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
    image_paths: list[Path],
    main_keyword: str = "",
    sub_keywords: list[str] | None = None,
    search_intent: str = "",
    model_name: str = "gemini-helium",
) -> GeneratedBlogContent:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    prompt = build_prompt(
        product_name=product_name,
        category=category,
        price_text=price_text,
        tone=tone,
        user_memo=user_memo,
        images=images,
        main_keyword=main_keyword,
        sub_keywords=sub_keywords,
        search_intent=search_intent,
    )

    opened_images: list[Image.Image] = []
    try:
        contents: list[object] = [prompt]
        for img_info, path in zip(images, image_paths, strict=False):
            pil_img = Image.open(path)
            opened_images.append(pil_img)
            contents.append(f"[사진 {img_info.index}: {img_info.filename}]")
            contents.append(pil_img)

        response = client.models.generate_content(
            model=model_name or settings.gemini_model,
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=GeneratedBlogContent,
                temperature=0.6,
            ),
        )
        if response.parsed is not None:
            return GeneratedBlogContent.model_validate(response.parsed)
        return GeneratedBlogContent.model_validate_json(response.text)
    finally:
        for pil_img in opened_images:
            pil_img.close()


def _generate_with_openai(
    *,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
    image_paths: list[Path],
    main_keyword: str = "",
    sub_keywords: list[str] | None = None,
    search_intent: str = "",
) -> GeneratedBlogContent:
    try:
        from openai import OpenAI
    except ImportError as exc:
        raise RuntimeError(
            "OpenAI 제공자를 사용하려면 `pip install openai`를 먼저 설치해 주세요."
        ) from exc

    client = OpenAI(api_key=settings.openai_api_key)
    prompt = build_prompt(
        product_name=product_name,
        category=category,
        price_text=price_text,
        tone=tone,
        user_memo=user_memo,
        images=images,
        main_keyword=main_keyword,
        sub_keywords=sub_keywords,
        search_intent=search_intent,
    )

    user_parts: list[dict] = [{"type": "text", "text": prompt}]
    for img_info, path in zip(images, image_paths, strict=False):
        b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        user_parts.append({"type": "text", "text": f"[사진 {img_info.index}: {img_info.filename}]"})
        user_parts.append(
            {
                "type": "image_url",
                "image_url": {"url": f"data:image/jpeg;base64,{b64}", "detail": "auto"},
            }
        )

    schema_json = json.dumps(GeneratedBlogContent.model_json_schema(), ensure_ascii=False)
    completion = client.chat.completions.create(
        model=settings.openai_model,
        response_format={"type": "json_object"},
        temperature=0.6,
        messages=[
            {
                "role": "system",
                "content": (
                    "반드시 다음 Pydantic JSON Schema와 정확히 일치하는 JSON 객체만 출력하세요:\n"
                    f"{schema_json}"
                ),
            },
            {"role": "user", "content": user_parts},
        ],
    )
    raw = completion.choices[0].message.content or "{}"
    return GeneratedBlogContent.model_validate_json(raw)


def _generate_demo(
    *,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
    main_keyword: str = "",
    sub_keywords: list[str] | None = None,
) -> GeneratedBlogContent:
    """API 키 없이도 전체 워크플로우를 체험·검증할 수 있는 로컬 데모 생성기."""
    clean_name = product_name.strip() or "토스쇼핑 추천 상품"
    clean_kw = (main_keyword or "").strip() or clean_name
    clean_subs = [k.strip() for k in (sub_keywords or []) if k.strip()]
    clean_cat = category.strip() or "생활용품"
    memo_lines = [line.strip("-• ").strip() for line in user_memo.splitlines() if line.strip()]

    ending = "요" if tone != "informative" else "습니다"
    price_note = f"참고 가격대는 {price_text} 선으로 확인했습니다." if price_text.strip() else "가격은 토스쇼핑 판매 시점에 따라 달라질 수 있어 링크에서 확인하시는 편이 정확합니다."

    titles = [
        f"{clean_kw} 실물 후기, 직접 살펴본 장단점 정리",
        f"{clean_kw} 구매 전 체크할 포인트 {max(3, len(images))}가지",
        f"{clean_kw} 솔직 사용 메모 ({clean_cat} 추천 체크)",
    ]

    intro = [
        f"요즘 {clean_cat} 쪽에서 많이 찾는 {clean_kw}({clean_name})을(를) 직접 살펴보고 핵심만 정리해 보았어{ending}."
        if ending == "요"
        else f"최근 {clean_cat} 카테고리에서 관심이 높은 {clean_kw}({clean_name})의 실물 포인트와 특징을 정리했습니다.",
        f"{price_note} 광고성 문구보다는 실제 사진 기준으로 어떤 점이 괜찮고 어떤 점을 미리 체크해야 하는지 정리했습니다.",
    ]
    if clean_subs:
        intro.append(f"특히 {', '.join(clean_subs[:2])} 키워드로 찾으시는 분들께 도움이 되도록 실물 위주로 체크했습니다.")
    if memo_lines:
        intro.append(f"특히 이번에 가장 궁금했던 부분은 '{memo_lines[0]}'이었는데, 아래 사진과 함께 차근차근 살펴보겠습니다.")

    photo_sections: list[PhotoSection] = []
    default_angles = [
        ("첫인상과 전체 외관", "전체적인 디자인과 마감 상태"),
        ("디테일 및 실물 포인트", "가까이서 본 소재감과 디테일"),
        ("실제 활용 모습", "일상 공간에 두고 써보는 장면"),
        ("구성품 및 크기감 체크", "함께 들어 있는 구성과 크기 비교"),
        ("추가 디테일 컷", "구매 전 참고하면 좋은 세부 포인트"),
    ]

    for idx, img in enumerate(images):
        title_hint, cap_hint = default_angles[idx % len(default_angles)]
        memo_snippet = memo_lines[idx] if idx < len(memo_lines) else ""
        orient = "세로 컷" if img.height > img.width else "가로 컷"

        body = [
            f"먼저 {title_hint}부터 살펴보면, 사진({orient})에서 보이는 것처럼 군더더기 없는 구성을 확인할 수 있습니다.",
        ]
        if memo_snippet:
            body.append(f"직접 느껴본 포인트로는 '{memo_snippet}' 부분이 가장 먼저 눈에 들어왔습니다.")
        else:
            body.append("[직접 경험 보완] 이 사진에서 독자에게 꼭 보여주고 싶은 실물 느낌이나 마감 디테일을 1~2줄 덧붙여 보세요.")

        photo_sections.append(
            PhotoSection(
                image_index=img.index,
                subheading=f"{img.index}. {clean_name} {title_hint}",
                caption=f"{clean_name} — {cap_hint}",
                alt_text=f"{clean_name} {title_hint} 실물 사진 {img.index}",
                body_paragraphs=body,
            )
        )

    pros = [
        f"사진으로 확인되는 깔끔한 외관과 {clean_cat} 용도에 맞춘 실용적인 구성",
        "토스 앱에서 바로 간편결제로 확인·구매할 수 있어 접근성이 편함",
    ]
    if memo_lines:
        pros.insert(0, f"직접 체감한 포인트: {memo_lines[0]}")
    else:
        pros.append("[직접 확인/입력] 실제 사용하면서 가장 만족스러웠던 기능 1가지를 적어 주세요.")

    cons = [
        "토스쇼핑 특가·쿠폰 여부에 따라 결제 시점 가격이 변동될 수 있음",
        "[직접 확인/입력] 사용하면서 아쉬웠던 점이나 호불호가 갈릴 만한 요소를 1가지 꼭 추가해 주세요.",
    ]

    recommended_for = [
        f"복잡한 비교 없이 실용적인 {clean_cat}을(를) 찾고 있는 분",
        "토스쇼핑 적립·간편결제를 자주 활용해 빠르게 받아보고 싶은 분",
    ]

    faqs = [
        FAQItem(
            question=f"{clean_name} 구매 전 꼭 확인할 부분은 무엇인가요?",
            answer="옵션별 구성품 차이와 상세 사이즈, 그리고 배송 일정은 판매자 페이지에서 최신 정보로 확인하는 것이 안전합니다.",
        ),
        FAQItem(
            question="가격이나 할인 혜택은 항상 동일한가요?",
            answer="토스쇼핑은 타임특가나 쿠폰 적용 여부에 따라 수시로 가격이 달라지므로 아래 링크에서 현재가를 확인해 보세요.",
        ),
    ]

    closing = [
        f"지금까지 {clean_name}의 실물 사진과 구매 전 체크할 포인트를 정리해 보았습니다.",
        "현재 판매 가격과 상세 옵션, 구매자 후기는 아래 토스쇼핑 링크에서 바로 확인하실 수 있습니다.",
    ]

    base_tags = [
        clean_name.replace(" ", ""),
        f"{clean_name}후기".replace(" ", ""),
        f"{clean_name}리뷰".replace(" ", ""),
        clean_cat.replace(" ", ""),
        "토스쇼핑",
        "토스쇼핑추천",
        "토스쉐어링크",
        "내돈내산리뷰" if "내돈내산" in user_memo else "실물리뷰",
        "구매전체크",
        "생활템추천",
    ]
    # 중복 제거 유지
    tags = list(dict.fromkeys(t for t in base_tags if t))

    threads_post = (
        f"요즘 찾던 {clean_name}, 직접 사진 찍어 장단점 정리해 봤어요.\n"
        f"괜찮았던 점은 물론 구매 전 체크할 포인트까지 솔직하게 담았습니다.\n"
        f"자세한 실물 사진과 상세 후기는 네이버 블로그 포스팅에서 확인해 보세요 👇\n"
        f"#토스쇼핑 #{clean_cat.replace(' ', '')}"
    )

    needs_check = [
        "현재 데모 모드로 생성되었습니다. .env에 GEMINI_API_KEY를 입력하면 실제 사진 내용을 분석해 더 구체적인 리뷰가 작성됩니다.",
        "본문 내 [직접 경험 보완] / [직접 확인/입력] 표시 부분을 본인 경험에 맞게 1~2줄 수정 후 발행하세요.",
        "토스 앱에서 '공개된 곳에 공유하기'로 발급한 쉐어링크인지 확인하세요.",
    ]

    return GeneratedBlogContent(
        title_candidates=titles,
        selected_title=titles[0],
        summary_quote=f"{clean_name} 실물 사진으로 확인한 핵심 포인트와 구매 전 체크리스트 요약",
        intro_paragraphs=intro,
        photo_sections=photo_sections,
        pros=pros,
        cons=cons,
        recommended_for=recommended_for,
        faqs=faqs,
        closing_paragraphs=closing,
        cta_label=f"👉 토스쇼핑에서 {clean_name} 상세 정보 확인하기",
        tags=tags,
        threads_post=threads_post,
        needs_user_check=needs_check,
    )
