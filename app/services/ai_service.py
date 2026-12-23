"""멀티모달 AI 기반 네이버 블로그 리뷰 생성 서비스 (Gemini / OpenAI / Demo)."""

from __future__ import annotations

import base64
import json
from pathlib import Path

from PIL import Image

from app.config import settings
from app.schemas import FAQItem, GeneratedBlogContent, PhotoSection, UploadedImageInfo

TONE_GUIDES = {
    "friendly": "친근하고 편안한 이웃 블로거 말투 ('~했어요', '~더라고요', 과하지 않은 공감 표현)",
    "honest": "솔직하고 담백한 실사용 리뷰어 말투 (장점과 아쉬운 점을 객관적으로 균형 있게 서술)",
    "informative": "깔끔하고 정보 정리 중심의 말투 (핵심 포인트, 비교 기준, 구매 체크리스트 강조)",
}


def build_prompt(
    *,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
) -> str:
    tone_desc = TONE_GUIDES.get(tone, TONE_GUIDES["honest"])
    image_list_text = "\n".join(
        f"- 사진 {img.index}: 파일명 {img.filename} ({img.width}x{img.height}px)" for img in images
    )
    memo_block = user_memo.strip() or "(별도 사용자 메모 없음 — 사진에서 직접 보이는 사실만 서술하고, 실사용 느낌은 [직접 경험 보완]으로 표시)"

    return f"""당신은 네이버 블로그 상위 노출 기준(D.I.A.+ 경험 정보, 모바일 가독성)과 공정위 추천·보증 심사지침을 잘 이해하는 전문 리뷰 에디터입니다.

아래 업로드된 상품 사진들과 사용자 메모를 바탕으로, **네이버 블로그 리뷰 초안**을 JSON 스키마에 정확히 맞춰 작성하세요.

[입력 정보]
- 상품명: {product_name}
- 카테고리: {category}
- 참고 가격대: {price_text or "미입력"}
- 원하는 말투: {tone_desc}
- 업로드된 사진 목록 ({len(images)}장):
{image_list_text}
- 사용자 실사용 메모:
{memo_block}

[필수 작성 규칙 — 반드시 준수]
1. **사실 기반 작성 (환각 절대 금지)**:
   - 업로드된 사진에서 실제로 확인되는 외관·색상·구성·디테일과 '사용자 실사용 메모'에 적힌 내용만 사실로 서술하세요.
   - 메모에 없는 사용 기간("한 달 써보니"), 측정 수치(무게, 용량, 배터리 시간), 할인율, 효능을 절대 지어내지 마세요.
   - 확인이 필요한 정보는 본문에 자연스럽게 `[직접 확인/입력]` 표기를 남기고 `needs_user_check` 목록에 적어주세요.
2. **네이버 모바일 가독성 최적화**:
   - 모든 문단(`intro_paragraphs`, `body_paragraphs`, `closing_paragraphs`)은 1~2문장(40~85자 내외)으로 짧게 끊어 작성하세요.
   - 스팸성 키워드 반복, 과장 광고 문구("무조건 사세요", "역대급 최저가", "100% 만족")를 금지합니다.
3. **사진 매칭**:
   - `photo_sections`는 업로드된 사진 수({len(images)}장)에 맞춰 `image_index`를 1부터 {len(images)}까지 빠짐없이 작성하세요.
   - 각 사진에서 실제로 보이는 포인트를 중심으로 소제목, 짧은 캡션, alt_text, 본문을 구성하세요.
4. **신뢰도 높은 구성**:
   - 장점(`pros`)뿐만 아니라 아쉬운 점 또는 구매 전 유의사항(`cons`)을 반드시 2개 이상 솔직하게 포함하세요.
   - `title_candidates`는 네이버 검색에서 클릭을 부르는 자연스러운 제목 3개(각 20~38자, 핵심 상품명 앞배치)로 작성하고, 그중 최선 1개를 `selected_title`에 넣으세요.
   - `tags`는 `#` 기호 없이 네이버 블로그 검색용 태그 10~12개를 작성하세요.
   - `threads_post`는 작성한 블로그 글로 초기 유입을 보내기 위한 스레드/SNS용 짧은 글(3~5줄, 과장 없이 핵심 요약 + 블로그/링크 안내)로 작성하세요.
   - 대가성 문구는 시스템이 별도로 자동 삽입하므로 본문에 중복으로 넣지 마세요.
"""


def generate_blog_content(
    *,
    post_id: str,
    product_name: str,
    category: str,
    price_text: str,
    tone: str,
    user_memo: str,
    images: list[UploadedImageInfo],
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
) -> GeneratedBlogContent:
    """API 키 없이도 전체 워크플로우를 체험·검증할 수 있는 로컬 데모 생성기."""
    clean_name = product_name.strip() or "토스쇼핑 추천 상품"
    clean_cat = category.strip() or "생활용품"
    memo_lines = [line.strip("-• ").strip() for line in user_memo.splitlines() if line.strip()]

    ending = "요" if tone != "informative" else "습니다"
    price_note = f"참고 가격대는 {price_text} 선으로 확인했습니다." if price_text.strip() else "가격은 토스쇼핑 판매 시점에 따라 달라질 수 있어 링크에서 확인하시는 편이 정확합니다."

    titles = [
        f"{clean_name} 실물 후기, 직접 살펴본 장단점 정리",
        f"토스쇼핑 {clean_name} 구매 전 체크할 포인트 {max(3, len(images))}가지",
        f"{clean_cat} 고민 중이라면? {clean_name} 솔직 사용 메모",
    ]

    intro = [
        f"요즘 {clean_cat} 쪽에서 눈여겨보던 {clean_name}을(를) 직접 살펴보고 핵심만 정리해 보았어{ending}."
        if ending == "요"
        else f"최근 {clean_cat} 카테고리에서 관심이 많았던 {clean_name}의 실물 포인트와 특징을 정리했습니다.",
        f"{price_note} 광고성 문구보다는 실제 사진 기준으로 어떤 점이 괜찮고 어떤 점을 미리 체크해야 하는지 정리했습니다.",
    ]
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
