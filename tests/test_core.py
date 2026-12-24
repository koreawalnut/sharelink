"""핵심 서비스 및 FastAPI 엔드포인트 단위·통합 테스트."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.main import create_app
from app.services.ai_service import _generate_demo
from app.services.image_service import build_images_zip, process_and_save_images
from app.services.naver_formatter import evaluate_compliance, render_outputs
from app.services.toss_client import (
    is_valid_sub_tag,
    sanitize_sub_tag,
    validate_sharelink_url,
)


def _make_sample_jpeg(width: int = 1600, height: int = 1200, color: tuple[int, int, int] = (49, 130, 246)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def test_toss_url_and_sub_tag_validation() -> None:
    ok, is_toss, _ = validate_sharelink_url("https://sharelink.toss.im/abc123")
    assert ok is True
    assert is_toss is True

    ok2, is_toss2, _ = validate_sharelink_url("https://example.com/item")
    assert ok2 is True
    assert is_toss2 is False

    ok3, is_toss3, _ = validate_sharelink_url("javascript:alert(1)")
    assert ok3 is False
    assert is_toss3 is False

    tag = sanitize_sub_tag("네이버 블로그 / 테스트 #1!")
    assert is_valid_sub_tag(tag)
    assert len(tag) <= 64

    custom = sanitize_sub_tag("naver_post-01.test")
    assert custom == "naver_post-01.test"
    assert is_valid_sub_tag(custom)


def test_image_processing_resize_and_zip(tmp_path: Path) -> None:
    raw = [
        ("large_photo.jpg", _make_sample_jpeg(2000, 1000, (10, 180, 90))),
        ("small_photo.png", _make_sample_jpeg(600, 800, (200, 80, 40))),
    ]
    saved = process_and_save_images("post123", raw, uploads_root=tmp_path)
    assert len(saved) == 2
    assert saved[0].filename == "01_photo.jpg"
    assert saved[0].width == 1200
    assert saved[0].height == 600
    assert saved[1].width == 600
    assert saved[1].height == 800

    zip_bytes = build_images_zip("post123", saved, [], uploads_root=tmp_path)
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        names = set(zf.namelist())
        assert "01_photo.jpg" in names
        assert "02_photo.jpg" in names
        assert "00_사진_배치_가이드.txt" in names


def test_end_to_end_api_demo_workflow(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "test.db", uploads_dir=tmp_path / "uploads")
    client = TestClient(app)

    # Health & home page
    r_home = client.get("/")
    assert r_home.status_code == 200
    assert "토스 쉐어링크" in r_home.text

    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    # Generate post in demo mode with 3 photos
    files = [
        ("images", ("front.jpg", _make_sample_jpeg(1400, 1400, (40, 120, 240)), "image/jpeg")),
        ("images", ("detail.jpg", _make_sample_jpeg(900, 1200, (3, 199, 90)), "image/jpeg")),
        ("images", ("use.jpg", _make_sample_jpeg(1000, 800, (240, 180, 40)), "image/jpeg")),
    ]
    data = {
        "product_name": "휴대용 미니 무선 선풍기",
        "sharelink_url": "https://toss.im/_m/sample1234",
        "category": "가전·IT",
        "price_text": "18,900원",
        "tone": "honest",
        "user_memo": "- 가볍고 가방에 쏙 들어감\n- 1단 소음이 조용해서 사무실에서도 무난함\n- C타입 충전이라 편함",
        "sub_tag": "naver_fan_01",
        "ai_provider": "demo",
    }

    r_gen = client.post("/api/posts/generate", data=data, files=files)
    assert r_gen.status_code == 200, r_gen.text
    post = r_gen.json()
    post_id = post["id"]

    assert post["ai_provider"] == "demo"
    assert post["sub_tag"] == "naver_fan_01"
    assert len(post["images"]) == 3
    assert len(post["content"]["photo_sections"]) == 3
    assert "수수료" in post["rendered"]["smarteditor_html"]
    assert "https://toss.im/_m/sample1234" in post["rendered"]["smarteditor_html"]
    assert post["compliance"]["ready_to_publish"] is True

    # Serve uploaded image
    img_url = post["images"][0]["url"]
    r_img = client.get(img_url)
    assert r_img.status_code == 200
    assert r_img.headers["content-type"] == "image/jpeg"

    # Download ZIP
    r_zip = client.get(f"/api/posts/{post_id}/images.zip")
    assert r_zip.status_code == 200
    with zipfile.ZipFile(io.BytesIO(r_zip.content), "r") as zf:
        assert "01_photo.jpg" in zf.namelist()
        assert "03_photo.jpg" in zf.namelist()
        assert "00_사진_배치_가이드.txt" in zf.namelist()

    # Update post: edit title, remove disclosure check -> verify compliance flags error
    r_upd_bad = client.put(
        f"/api/posts/{post_id}",
        json={"disclosure_text": "", "selected_title": "수정된 제목 <script>alert(1)</script>"},
    )
    assert r_upd_bad.status_code == 200
    bad_post = r_upd_bad.json()
    assert bad_post["compliance"]["ready_to_publish"] is False
    # HTML XSS escaping check
    assert "<script>" not in bad_post["rendered"]["preview_html"]
    assert "&lt;script&gt;" in bad_post["rendered"]["preview_html"]

    # Restore disclosure and mark published
    r_upd_ok = client.put(
        f"/api/posts/{post_id}",
        json={
            "disclosure_text": "이 포스팅은 토스 쉐어링크 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.",
            "selected_title": "휴대용 미니 무선 선풍기 실물 리뷰",
            "status": "published",
            "published_url": "https://blog.naver.com/myblog/123456",
        },
    )
    assert r_upd_ok.status_code == 200
    ok_post = r_upd_ok.json()
    assert ok_post["status"] == "published"
    assert ok_post["compliance"]["ready_to_publish"] is True

    # List & Delete
    r_list = client.get("/api/posts")
    assert r_list.status_code == 200
    assert len(r_list.json()) == 1

    r_del = client.delete(f"/api/posts/{post_id}")
    assert r_del.status_code == 200
    assert client.get(f"/api/posts/{post_id}").status_code == 404


def test_reject_invalid_sharelink_url(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "test.db", uploads_dir=tmp_path / "uploads")
    client = TestClient(app)

    files = [("images", ("a.jpg", _make_sample_jpeg(), "image/jpeg"))]
    r = client.post(
        "/api/posts/generate",
        data={
            "product_name": "테스트 상품",
            "sharelink_url": "not-a-url",
            "ai_provider": "demo",
        },
        files=files,
    )
    assert r.status_code == 400


def test_formatter_and_compliance_placeholder_detection(tmp_path: Path) -> None:
    imgs = process_and_save_images(
        "p999",
        [("one.jpg", _make_sample_jpeg()), ("two.jpg", _make_sample_jpeg())],
        uploads_root=tmp_path,
    )
    content = _generate_demo(
        product_name="접이식 캠핑 의자",
        category="생활용품",
        price_text="25,000원",
        tone="friendly",
        user_memo="",
        images=imgs,
    )
    rendered = render_outputs(
        content=content,
        selected_title=content.selected_title,
        images=imgs,
        sharelink_url="https://toss.im/item/chair",
        disclosure_text="이 포스팅은 토스 쉐어링크 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.",
    )
    assert "[여기에 사진 1 삽입:" in rendered.smarteditor_html
    assert "[여기에 사진 1 삽입:" not in rendered.smarteditor_html_no_placeholders

    report = evaluate_compliance(
        content=content,
        selected_title=content.selected_title,
        images=imgs,
        sharelink_url="https://toss.im/item/chair",
        disclosure_text="이 포스팅은 토스 쉐어링크 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.",
    )
    placeholder_chk = next(c for c in report.checks if c.key == "placeholders")
    assert placeholder_chk.passed is False
    assert placeholder_chk.level == "warn"


def test_seo_prompt_and_manual_ai_import_workflow(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "test.db", uploads_dir=tmp_path / "uploads")
    client = TestClient(app)

    # 1) Prepare SEO prompt (API 비용 0원)
    r_prompt = client.post(
        "/api/posts/prepare-prompt",
        data={
            "product_name": "저소음 휴대용 미니 선풍기",
            "category": "가전·IT",
            "main_keyword": "휴대용 무선 선풍기",
            "sub_keywords": "저소음 손풍기, 사무실 선풍기, C타입 충전",
            "search_intent": "여름 출퇴근용 가볍고 조용한 선풍기 찾는 직장인",
            "image_names": "01_front.jpg\n02_detail.jpg\n03_desk.jpg",
            "image_count": "3",
        },
    )
    assert r_prompt.status_code == 200, r_prompt.text
    prep = r_prompt.json()
    assert "휴대용 무선 선풍기" in prep["prompt_text"]
    assert "저소음 손풍기" in prep["prompt_text"]
    assert "```json" in prep["prompt_text"]
    assert prep["image_count"] == 3

    # 2) Import messy web AI response (prose + fenced JSON + trailing comma)
    messy_ai_response = """네! 요청하신 네이버 블로그 SEO 리뷰 초안입니다.

```json
{
  "title_candidates": [
    "휴대용 무선 선풍기 실물 후기, 저소음 손풍기 장단점",
    "휴대용 무선 선풍기 구매 전 체크 3가지",
    "휴대용 무선 선풍기 사무실 선풍기 실사용 메모"
  ],
  "selected_title": "휴대용 무선 선풍기 실물 후기, 저소음 손풍기 장단점",
  "summary_quote": "출퇴근과 사무실에서 쓰기 좋은 휴대용 무선 선풍기 실물 리뷰",
  "intro_paragraphs": [
    "여름 출퇴근길마다 휴대용 무선 선풍기를 찾다가 직접 살펴보았습니다.",
    "저소음 손풍기와 C타입 충전 지원 여부를 중점적으로 확인했습니다."
  ],
  "photo_sections": [
    {
      "image_index": 1,
      "subheading": "1. 휴대용 무선 선풍기 전체 외관",
      "caption": "깔끔한 매트 질감의 본체",
      "alt_text": "휴대용 무선 선풍기 정면 실물 사진",
      "body_paragraphs": ["한 손에 들어오는 크기라 가방에 쏙 들어갑니다."]
    },
    {
      "image_index": 2,
      "subheading": "2. C타입 충전 포트 및 버튼 마감",
      "caption": "별도 케이블이 필요 없는 C타입 단자",
      "alt_text": "휴대용 무선 선풍기 C타입 충전 디테일",
      "body_paragraphs": ["사무실 선풍기로 쓸 때 스마트폰 케이블을 그대로 쓸 수 있어 편합니다."]
    },
    {
      "image_index": 3,
      "subheading": "3. 책상 위 거치 활용 모습",
      "caption": "탁상용으로도 안정적인 거치감",
      "alt_text": "사무실 선풍기 거치 사진",
      "body_paragraphs": ["1단 바람은 조용해서 사무실에서도 부담이 적었습니다."]
    }
  ],
  "pros": ["가벼운 무게와 휴대성", "C타입 충전 호환", "1단 저소음 운전"],
  "cons": ["3단 최대 풍량에서는 소음이 다소 있음", "특가 시점에 따라 가격 변동"],
  "recommended_for": ["출퇴근용 저소음 손풍기를 찾는 분", "사무실 선풍기가 필요한 직장인"],
  "faqs": [
    {"question": "사무실에서 써도 조용한가요?", "answer": "1단 기준으로는 무난하지만 3단은 소음이 느껴집니다."}
  ],
  "closing_paragraphs": ["지금까지 휴대용 무선 선풍기 실물 포인트를 정리해 보았습니다."],
  "cta_label": "👉 토스쇼핑에서 상세 정보 보기",
  "tags": ["휴대용무선선풍기", "저소음손풍기", "사무실선풍기", "C타입충전", "토스쇼핑", "미니선풍기", "여름필수템"],
  "threads_post": "휴대용 무선 선풍기 실물 후기 정리했어요!",
  "needs_user_check": [],
}
```

도움이 되셨길 바랍니다!"""

    files = [
        ("images", ("01_front.jpg", _make_sample_jpeg(), "image/jpeg")),
        ("images", ("02_detail.jpg", _make_sample_jpeg(), "image/jpeg")),
        ("images", ("03_desk.jpg", _make_sample_jpeg(), "image/jpeg")),
    ]
    r_imp = client.post(
        "/api/posts/import-result",
        data={
            "product_name": "저소음 휴대용 미니 선풍기",
            "sharelink_url": "https://toss.im/_m/fan999",
            "raw_ai_response": messy_ai_response,
            "main_keyword": "휴대용 무선 선풍기",
            "sub_keywords": "저소음 손풍기, 사무실 선풍기, C타입 충전",
        },
        files=files,
    )
    assert r_imp.status_code == 200, r_imp.text
    post = r_imp.json()
    assert post["ai_provider"] == "manual-seo"
    assert post["main_keyword"] == "휴대용 무선 선풍기"
    assert len(post["sub_keywords"]) == 3

    checks = {c["key"]: c for c in post["compliance"]["checks"]}
    assert checks["seo_title_keyword"]["passed"] is True
    assert checks["seo_body_density"]["passed"] is True
    assert checks["seo_sub_keywords"]["passed"] is True
    assert post["compliance"]["ready_to_publish"] is True


