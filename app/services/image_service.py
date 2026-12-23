"""네이버 블로그용 이미지 최적화, 개인정보(EXIF) 제거 및 ZIP 패키징."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import settings
from app.schemas import PhotoSection, UploadedImageInfo

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


class ImageValidationError(ValueError):
    """업로드 이미지 검증 실패 예외."""


def process_and_save_images(
    post_id: str,
    raw_files: list[tuple[str, bytes]],
    uploads_root: Path | None = None,
) -> list[UploadedImageInfo]:
    """업로드된 사진들을 EXIF 방향 보정 + 메타데이터 제거 + 네이버 권장 너비(최대 1200px)로 저장한다."""
    if not raw_files:
        raise ImageValidationError("상품 사진을 최소 1장 이상 업로드해 주세요.")
    if len(raw_files) > settings.max_image_count:
        raise ImageValidationError(
            f"사진은 한 번에 최대 {settings.max_image_count}장까지 업로드할 수 있습니다."
        )

    root = uploads_root or settings.uploads_dir
    post_dir = root / post_id
    post_dir.mkdir(parents=True, exist_ok=True)

    max_bytes = settings.max_image_size_mb * 1024 * 1024
    saved: list[UploadedImageInfo] = []

    for idx, (orig_name, payload) in enumerate(raw_files, start=1):
        ext = Path(orig_name or "photo.jpg").suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise ImageValidationError(
                f"지원하지 않는 이미지 형식입니다: {orig_name} (JPG, PNG, WEBP 지원)"
            )
        if len(payload) > max_bytes:
            raise ImageValidationError(
                f"이미지 용량이 너무 큽니다: {orig_name} (최대 {settings.max_image_size_mb}MB)"
            )

        try:
            with Image.open(io.BytesIO(payload)) as img:
                # 스마트폰 세로 사진 회전 보정 후 EXIF(위치/기기정보) 제거를 위해 새 RGB 이미지로 정규화
                oriented = ImageOps.exif_transpose(img)
                if oriented.mode in ("RGBA", "LA", "P"):
                    background = Image.new("RGB", oriented.size, (255, 255, 255))
                    rgba = oriented.convert("RGBA")
                    background.paste(rgba, mask=rgba.split()[-1])
                    rgb_img = background
                else:
                    rgb_img = oriented.convert("RGB")

                max_w = settings.naver_image_max_width
                if rgb_img.width > max_w:
                    ratio = max_w / float(rgb_img.width)
                    new_h = max(1, int(rgb_img.height * ratio))
                    rgb_img = rgb_img.resize((max_w, new_h), Image.Resampling.LANCZOS)

                filename = f"{idx:02d}_photo.jpg"
                dest = post_dir / filename
                rgb_img.save(dest, format="JPEG", quality=88, optimize=True)
                width, height = rgb_img.size
                size_kb = round(dest.stat().st_size / 1024.0, 1)
        except UnidentifiedImageError as exc:
            raise ImageValidationError(f"손상되었거나 읽을 수 없는 이미지입니다: {orig_name}") from exc

        saved.append(
            UploadedImageInfo(
                index=idx,
                filename=filename,
                original_name=orig_name or filename,
                url=f"/uploads/{post_id}/{filename}",
                width=width,
                height=height,
                size_kb=size_kb,
            )
        )

    return saved


def build_images_zip(
    post_id: str,
    images: list[UploadedImageInfo],
    photo_sections: list[PhotoSection],
    uploads_root: Path | None = None,
) -> bytes:
    """네이버 스마트에디터 ONE에 순서대로 드래그할 수 있도록 번호 매긴 이미지와 캡션 가이드를 ZIP으로 묶는다."""
    root = uploads_root or settings.uploads_dir
    post_dir = root / post_id
    section_map = {sec.image_index: sec for sec in photo_sections}

    guide_lines = [
        "=== 네이버 스마트에디터 ONE 사진 배치 가이드 ===",
        "1. 스튜디오에서 '스마트에디터 서식 복사' 후 블로그 에디터에 Ctrl+V로 붙여넣으세요.",
        "2. 본문의 [사진 N] 표시 위치에 아래 번호 순서대로 이미지를 드래그해 넣으세요.",
        "3. (권장) 이미지를 클릭해 아래 캡션과 대체 텍스트를 입력하면 검색 품질에 도움이 됩니다.",
        "",
    ]

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for img in images:
            file_path = post_dir / img.filename
            if file_path.exists():
                zf.write(file_path, arcname=img.filename)

            sec = section_map.get(img.index)
            guide_lines.append(f"[사진 {img.index}] 파일명: {img.filename} ({img.width}x{img.height}, {img.size_kb}KB)")
            if sec:
                guide_lines.append(f"  - 소제목: {sec.subheading}")
                guide_lines.append(f"  - 추천 캡션: {sec.caption}")
                guide_lines.append(f"  - 대체 텍스트(alt): {sec.alt_text}")
            guide_lines.append("")

        zf.writestr("00_사진_배치_가이드.txt", "\n".join(guide_lines).encode("utf-8"))

    buffer.seek(0)
    return buffer.getvalue()
