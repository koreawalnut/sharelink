"""네이버 스마트에디터 ONE 최적화 HTML/텍스트 렌더링 및 컴플라이언스 검증."""

from __future__ import annotations

import html
import re

from app.schemas import (
    ComplianceCheckItem,
    ComplianceReport,
    GeneratedBlogContent,
    RenderedOutputs,
    UploadedImageInfo,
)
from app.services.toss_client import validate_sharelink_url

PLACEHOLDER_PATTERN = re.compile(r"\[직접\s*(확인|입력|경험)[^\]]*\]")


def _esc(text: str) -> str:
    return html.escape((text or "").strip())


def _safe_href(url: str) -> str:
    cleaned = (url or "").strip()
    is_valid, _, _ = validate_sharelink_url(cleaned)
    return html.escape(cleaned, quote=True) if is_valid else "#"


def render_outputs(
    *,
    content: GeneratedBlogContent,
    selected_title: str,
    images: list[UploadedImageInfo],
    sharelink_url: str,
    disclosure_text: str,
) -> RenderedOutputs:
    """네이버 블로그 미리보기 HTML, 스마트에디터 붙여넣기용 HTML, 일반 텍스트를 생성한다."""
    image_map = {img.index: img for img in images}
    href = _safe_href(sharelink_url)

    preview_html = _build_html(
        content=content,
        selected_title=selected_title,
        image_map=image_map,
        href=href,
        raw_url=sharelink_url,
        disclosure_text=disclosure_text,
        mode="preview",
    )
    smarteditor_html = _build_html(
        content=content,
        selected_title=selected_title,
        image_map=image_map,
        href=href,
        raw_url=sharelink_url,
        disclosure_text=disclosure_text,
        mode="smarteditor_with_guides",
    )
    smarteditor_no_ph = _build_html(
        content=content,
        selected_title=selected_title,
        image_map=image_map,
        href=href,
        raw_url=sharelink_url,
        disclosure_text=disclosure_text,
        mode="smarteditor_clean",
    )
    plain_text = _build_plain_text(
        content=content,
        selected_title=selected_title,
        image_map=image_map,
        raw_url=sharelink_url,
        disclosure_text=disclosure_text,
    )

    clean_tags = [t.lstrip("#").strip() for t in content.tags if t.strip()]
    tags_comma = ", ".join(clean_tags)
    hashtags_space = " ".join(f"#{t.replace(' ', '')}" for t in clean_tags)

    return RenderedOutputs(
        preview_html=preview_html,
        smarteditor_html=smarteditor_html,
        smarteditor_html_no_placeholders=smarteditor_no_ph,
        plain_text=plain_text,
        tags_comma=tags_comma,
        hashtags_space=hashtags_space,
    )


def _build_html(
    *,
    content: GeneratedBlogContent,
    selected_title: str,
    image_map: dict[int, UploadedImageInfo],
    href: str,
    raw_url: str,
    disclosure_text: str,
    mode: str,
) -> str:
    parts: list[str] = []

    if mode == "preview":
        parts.append(
            f'<h1 style="font-size:24px;line-height:1.4;margin:0 0 16px;color:#111827;">{_esc(selected_title)}</h1>'
        )

    # 공정위·토스 쉐어링크 대가성 문구 (상단 명시)
    if disclosure_text.strip():
        parts.append(
            '<p style="font-size:13px;color:#6b7280;background:#f8fafc;border:1px solid #e5e7eb;'
            'padding:10px 14px;border-radius:8px;margin:0 0 20px;line-height:1.6;">'
            f"{_esc(disclosure_text)}"
            "</p>"
        )

    # 상단 핵심 인용구
    if content.summary_quote.strip():
        parts.append(
            '<blockquote style="border-left:4px solid #03c75a;margin:0 0 22px;padding:10px 16px;'
            'background:#f3fbf6;color:#1f2937;font-weight:600;line-height:1.7;">'
            f"{_esc(content.summary_quote)}"
            "</blockquote>"
        )

    # 도입부
    for para in content.intro_paragraphs:
        if para.strip():
            parts.append(
                f'<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">{_esc(para)}</p>'
            )

    parts.append('<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />')

    # 사진별 리뷰 섹션
    for sec in content.photo_sections:
        parts.append(
            f'<h2 style="font-size:19px;line-height:1.45;margin:24px 0 12px;color:#111827;">{_esc(sec.subheading)}</h2>'
        )
        img = image_map.get(sec.image_index)
        if mode == "preview" and img is not None:
            parts.append(
                '<figure style="margin:14px 0 16px;text-align:center;">'
                f'<img src="{html.escape(img.url, quote=True)}" alt="{_esc(sec.alt_text)}" '
                'style="max-width:100%;border-radius:10px;border:1px solid #e5e7eb;" />'
                f'<figcaption style="font-size:13px;color:#6b7280;margin-top:6px;">'
                f"[{img.filename}] {_esc(sec.caption)}"
                "</figcaption></figure>"
            )
        elif mode == "smarteditor_with_guides":
            fname = img.filename if img else f"{sec.image_index:02d}_photo.jpg"
            parts.append(
                '<p style="margin:12px 0 14px;padding:10px 12px;background:#fffbeb;'
                'border:1px dashed #f59e0b;color:#92400e;font-size:14px;line-height:1.6;">'
                f"<strong>📷 [여기에 사진 {sec.image_index} 삽입: {_esc(fname)}]</strong><br/>"
                f"추천 캡션: {_esc(sec.caption)}"
                "</p>"
            )

        for para in sec.body_paragraphs:
            if para.strip():
                parts.append(
                    f'<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">{_esc(para)}</p>'
                )

    parts.append('<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />')

    # 장단점 정리
    parts.append(
        '<h2 style="font-size:19px;line-height:1.45;margin:22px 0 12px;color:#111827;">장점과 아쉬운 점 솔직 정리</h2>'
    )
    if content.pros:
        parts.append('<p style="margin:0 0 8px;font-weight:700;color:#059669;">👍 좋았던 점</p>')
        parts.append('<ul style="margin:0 0 16px;padding-left:20px;line-height:1.8;color:#222;">')
        for item in content.pros:
            if item.strip():
                parts.append(f"<li>{_esc(item)}</li>")
        parts.append("</ul>")

    if content.cons:
        parts.append('<p style="margin:0 0 8px;font-weight:700;color:#d97706;">🤔 구매 전 고려할 점</p>')
        parts.append('<ul style="margin:0 0 18px;padding-left:20px;line-height:1.8;color:#222;">')
        for item in content.cons:
            if item.strip():
                parts.append(f"<li>{_esc(item)}</li>")
        parts.append("</ul>")

    # 추천 대상
    if content.recommended_for:
        parts.append(
            '<h3 style="font-size:17px;line-height:1.45;margin:20px 0 10px;color:#111827;">이런 분께 추천해요</h3>'
        )
        parts.append('<ul style="margin:0 0 18px;padding-left:20px;line-height:1.8;color:#222;">')
        for item in content.recommended_for:
            if item.strip():
                parts.append(f"<li>{_esc(item)}</li>")
        parts.append("</ul>")

    # FAQ
    if content.faqs:
        parts.append(
            '<h3 style="font-size:17px;line-height:1.45;margin:20px 0 12px;color:#111827;">구매 전 체크포인트 (FAQ)</h3>'
        )
        for faq in content.faqs:
            parts.append(
                f'<p style="margin:0 0 4px;font-weight:700;color:#111827;line-height:1.7;">Q. {_esc(faq.question)}</p>'
            )
            parts.append(
                f'<p style="margin:0 0 14px;color:#374151;line-height:1.8;">A. {_esc(faq.answer)}</p>'
            )

    parts.append('<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />')

    # 마무리
    for para in content.closing_paragraphs:
        if para.strip():
            parts.append(
                f'<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">{_esc(para)}</p>'
            )

    # 토스 쉐어링크 CTA 블록
    cta_label = content.cta_label.strip() or "토스쇼핑에서 상품 상세 보기"
    parts.append(
        '<p style="margin:18px 0 12px;padding:14px 16px;background:#eff6ff;'
        'border:1px solid #bfdbfe;border-radius:10px;text-align:center;line-height:1.7;">'
        f'<a href="{href}" target="_blank" rel="noopener noreferrer" '
        'style="color:#1d4ed8;font-weight:700;font-size:16px;text-decoration:underline;">'
        f"{_esc(cta_label)}</a><br/>"
        f'<span style="font-size:12px;color:#64748b;word-break:break-all;">{_esc(raw_url)}</span>'
        "</p>"
    )

    # 하단 대가성 재고지 (스크롤 끝에서도 명확히 보이도록)
    if disclosure_text.strip():
        parts.append(
            f'<p style="margin:16px 0 0;font-size:12px;color:#6b7280;line-height:1.6;">※ {_esc(disclosure_text)}</p>'
        )

    return "\n".join(parts)


def _build_plain_text(
    *,
    content: GeneratedBlogContent,
    selected_title: str,
    image_map: dict[int, UploadedImageInfo],
    raw_url: str,
    disclosure_text: str,
) -> str:
    lines: list[str] = [selected_title, "=" * 40]
    if disclosure_text.strip():
        lines.extend([disclosure_text.strip(), ""])
    if content.summary_quote.strip():
        lines.extend([f"> {content.summary_quote.strip()}", ""])

    lines.extend([p.strip() for p in content.intro_paragraphs if p.strip()])
    lines.append("")

    for sec in content.photo_sections:
        img = image_map.get(sec.image_index)
        fname = img.filename if img else f"{sec.image_index:02d}_photo.jpg"
        lines.append(f"## {sec.subheading}")
        lines.append(f"[사진 {sec.image_index}: {fname}] 캡션: {sec.caption}")
        lines.extend([p.strip() for p in sec.body_paragraphs if p.strip()])
        lines.append("")

    lines.append("## 장점과 아쉬운 점 솔직 정리")
    lines.append("[좋았던 점]")
    lines.extend([f"- {x}" for x in content.pros if x.strip()])
    lines.append("")
    lines.append("[구매 전 고려할 점]")
    lines.extend([f"- {x}" for x in content.cons if x.strip()])
    lines.append("")

    if content.recommended_for:
        lines.append("## 이런 분께 추천해요")
        lines.extend([f"- {x}" for x in content.recommended_for if x.strip()])
        lines.append("")

    if content.faqs:
        lines.append("## 구매 전 체크포인트 (FAQ)")
        for faq in content.faqs:
            lines.append(f"Q. {faq.question}")
            lines.append(f"A. {faq.answer}")
        lines.append("")

    lines.extend([p.strip() for p in content.closing_paragraphs if p.strip()])
    lines.append("")
    lines.append(f"{content.cta_label}: {raw_url}")
    if disclosure_text.strip():
        lines.append(f"※ {disclosure_text.strip()}")

    clean_tags = [f"#{t.lstrip('#').replace(' ', '')}" for t in content.tags if t.strip()]
    if clean_tags:
        lines.extend(["", " ".join(clean_tags)])

    return "\n".join(lines).strip()


def evaluate_compliance(
    *,
    content: GeneratedBlogContent,
    selected_title: str,
    images: list[UploadedImageInfo],
    sharelink_url: str,
    disclosure_text: str,
    main_keyword: str = "",
    sub_keywords: list[str] | None = None,
) -> ComplianceReport:
    """토스 쉐어링크 약관, 공정위 지침 및 네이버 블로그 SEO·품질 기준을 점검한다."""
    checks: list[ComplianceCheckItem] = []

    # 1. 대가성 문구 검증
    disc = (disclosure_text or "").strip()
    has_disclosure = bool(disc) and any(k in disc for k in ("수수료", "대가", "제휴", "쉐어링크"))
    checks.append(
        ComplianceCheckItem(
            key="disclosure",
            label="대가성 문구 명시 (필수)",
            passed=has_disclosure,
            level="ok" if has_disclosure else "error",
            message=(
                "경제적 이해관계(수수료 제공) 문구가 본문 상·하단에 포함되었습니다."
                if has_disclosure
                else "토스 쉐어링크 대가성 문구가 누락되었거나 핵심 키워드(수수료/쉐어링크 등)가 없습니다."
            ),
        )
    )

    # 2. 쉐어링크 URL 검증
    url_valid, is_toss, url_msg = validate_sharelink_url(sharelink_url)
    checks.append(
        ComplianceCheckItem(
            key="sharelink_url",
            label="쉐어링크 URL 유효성",
            passed=url_valid and is_toss,
            level="ok" if (url_valid and is_toss) else ("warn" if url_valid else "error"),
            message=url_msg,
        )
    )

    # 3. 사진 개수 (네이버 실물 리뷰 권장 3장+)
    img_count = len(images)
    checks.append(
        ComplianceCheckItem(
            key="image_count",
            label=f"직접 촬영 사진 ({img_count}장)",
            passed=img_count >= 3,
            level="ok" if img_count >= 3 else "warn",
            message=(
                f"총 {img_count}장의 사진이 배치되었습니다. (네이버 실물 리뷰 권장 3장 이상 충족)"
                if img_count >= 3
                else f"현재 {img_count}장입니다. 네이버 블로그 상위 노출을 위해 직접 찍은 사진 3~5장을 권장합니다."
            ),
        )
    )

    # 4. 제목 길이 (15~42자 권장)
    title_len = len((selected_title or "").strip())
    title_ok = 12 <= title_len <= 42
    checks.append(
        ComplianceCheckItem(
            key="title_length",
            label=f"네이버 검색 제목 길이 ({title_len}자)",
            passed=title_ok,
            level="ok" if title_ok else "warn",
            message=(
                "모바일 검색 결과에서 잘리지 않는 적절한 길이입니다."
                if title_ok
                else "네이버 모바일 검색 최적화를 위해 12~42자 사이로 다듬는 것을 권장합니다."
            ),
        )
    )

    # 5. 본문 분량 (공백 제외 글자 수)
    body_chunks: list[str] = list(content.intro_paragraphs)
    for sec in content.photo_sections:
        body_chunks.append(sec.subheading)
        body_chunks.extend(sec.body_paragraphs)
    body_chunks.extend(content.pros)
    body_chunks.extend(content.cons)
    body_chunks.extend(content.recommended_for)
    for faq in content.faqs:
        body_chunks.extend([faq.question, faq.answer])
    body_chunks.extend(content.closing_paragraphs)

    full_body = "\n".join(body_chunks)
    char_count = len(re.sub(r"\s+", "", full_body))
    length_ok = 600 <= char_count <= 2800
    checks.append(
        ComplianceCheckItem(
            key="body_length",
            label=f"본문 정보량 (공백 제외 {char_count}자)",
            passed=length_ok,
            level="ok" if length_ok else "warn",
            message=(
                "정보성 리뷰로 적정한 분량입니다."
                if length_ok
                else "너무 짧으면 홍보성 저품질 위험이 있습니다. 실사용 경험을 덧붙여 600자 이상으로 보완해 보세요."
            ),
        )
    )

    # 6. 장단점 균형
    balanced = len([p for p in content.pros if p.strip()]) >= 2 and len([c for c in content.cons if c.strip()]) >= 1
    checks.append(
        ComplianceCheckItem(
            key="balanced_review",
            label="장단점 균형 (신뢰도)",
            passed=balanced,
            level="ok" if balanced else "warn",
            message=(
                "장점과 구매 전 고려할 점이 균형 있게 포함되었습니다."
                if balanced
                else "장점만 나열하면 광고글로 보이기 쉽습니다. 아쉬운 점이나 유의사항을 1개 이상 추가하세요."
            ),
        )
    )

    # 7. 미완료 플레이스홀더 잔여 검사
    placeholders = PLACEHOLDER_PATTERN.findall(full_body)
    no_placeholders = len(placeholders) == 0
    checks.append(
        ComplianceCheckItem(
            key="placeholders",
            label="직접 보완 표시([직접 확인/입력]) 정리",
            passed=no_placeholders,
            level="ok" if no_placeholders else "warn",
            message=(
                "남아 있는 [직접 확인/입력] 문구가 없습니다."
                if no_placeholders
                else f"본문에 아직 수정하지 않은 [직접 확인/보완] 문구가 {len(placeholders)}곳 남아 있습니다."
            ),
        )
    )

    # 8. 태그 개수
    tag_count = len([t for t in content.tags if t.strip()])
    tags_ok = 6 <= tag_count <= 15
    checks.append(
        ComplianceCheckItem(
            key="tags",
            label=f"네이버 블로그 태그 ({tag_count}개)",
            passed=tags_ok,
            level="ok" if tags_ok else "warn",
            message=(
                "검색 유입에 적절한 태그 수입니다."
                if tags_ok
                else "네이버 태그는 핵심 키워드 중심으로 6~15개 구성을 권장합니다."
            ),
        )
    )

    # 9. SEO 메인 키워드 점검 (입력된 경우)
    kw = (main_keyword or "").strip()
    if kw:
        kw_lower = kw.lower()
        title_clean = (selected_title or "").strip()
        title_idx = title_clean.lower().find(kw_lower)
        title_kw_ok = 0 <= title_idx <= 16
        checks.append(
            ComplianceCheckItem(
                key="seo_title_keyword",
                label=f"SEO 제목 메인 키워드 ('{kw}')",
                passed=title_kw_ok,
                level="ok" if title_kw_ok else "warn",
                message=(
                    f"메인 키워드가 제목 앞쪽({title_idx + 1}번째 글자)에 잘 배치되었습니다."
                    if title_kw_ok
                    else (
                        "메인 키워드가 제목 뒤쪽에 있습니다. 네이버 SEO를 위해 앞 15자 이내 배치를 권장합니다."
                        if title_idx > 16
                        else f"제목에 메인 키워드('{kw}')가 포함되어 있지 않습니다."
                    )
                ),
            )
        )

        body_kw_count = full_body.lower().count(kw_lower)
        density_ok = 2 <= body_kw_count <= 9
        checks.append(
            ComplianceCheckItem(
                key="seo_body_density",
                label=f"SEO 본문 키워드 빈도 ({body_kw_count}회)",
                passed=density_ok,
                level="ok" if density_ok else "warn",
                message=(
                    f"메인 키워드가 본문에 {body_kw_count}회 자연스럽게 분산되어 있습니다. (권장 3~8회)"
                    if density_ok
                    else (
                        f"메인 키워드가 {body_kw_count}회 과도하게 반복됩니다. 키워드 도배 저품질 방지를 위해 줄여 주세요."
                        if body_kw_count > 9
                        else f"본문에 메인 키워드가 {body_kw_count}회만 등장합니다. 소제목·본문에 3~6회 자연스럽게 넣어 보세요."
                    )
                ),
            )
        )

    # 10. SEO 서브·롱테일 키워드 반영률
    subs = [k.strip() for k in (sub_keywords or []) if k and k.strip()]
    if subs:
        searchable = (selected_title + "\n" + full_body + "\n" + " ".join(content.tags)).lower()
        matched = [k for k in subs if k.lower() in searchable]
        sub_ok = len(matched) >= max(1, (len(subs) + 1) // 2)
        missing = [k for k in subs if k not in matched]
        checks.append(
            ComplianceCheckItem(
                key="seo_sub_keywords",
                label=f"SEO 서브 키워드 반영 ({len(matched)}/{len(subs)})",
                passed=sub_ok,
                level="ok" if sub_ok else "warn",
                message=(
                    f"서브 키워드({', '.join(matched)})가 글에 자연스럽게 반영되었습니다."
                    if sub_ok
                    else f"누락된 서브 키워드: {', '.join(missing)} — 소제목이나 FAQ에 자연스럽게 추가해 보세요."
                ),
            )
        )

    # 점수 계산
    score = 100
    has_error = False
    for chk in checks:
        if chk.level == "error":
            has_error = True
            score -= 30
        elif chk.level == "warn":
            score -= 8
    score = max(0, min(100, score))

    estimated_read_seconds = max(30, int(char_count / 7))

    return ComplianceReport(
        score=score,
        ready_to_publish=not has_error,
        checks=checks,
        char_count=char_count,
        estimated_read_seconds=estimated_read_seconds,
    )
