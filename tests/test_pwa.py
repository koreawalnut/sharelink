"""GitHub Pages 모바일 PWA 정적 파일·매니페스트·서비스워커 정합성 테스트."""

from __future__ import annotations

import json
import re
from pathlib import Path

DOCS_DIR = Path(__file__).resolve().parent.parent / "docs"


def test_pwa_required_files_and_manifest() -> None:
    assert (DOCS_DIR / ".nojekyll").is_file()
    assert (DOCS_DIR / "index.html").is_file()
    assert (DOCS_DIR / "sw.js").is_file()

    manifest_path = DOCS_DIR / "manifest.webmanifest"
    assert manifest_path.is_file()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    # GitHub Pages 서브경로 호환을 위해 상대경로(./) 필수
    assert manifest["start_url"] == "./"
    assert manifest["scope"] == "./"
    assert manifest["display"] == "standalone"

    for icon in manifest["icons"]:
        src = icon["src"]
        assert src.startswith("./"), f"아이콘 경로는 상대경로여야 합니다: {src}"
        assert (DOCS_DIR / src.removeprefix("./")).is_file(), f"아이콘 누락: {src}"


def test_service_worker_app_shell_paths_exist() -> None:
    sw_text = (DOCS_DIR / "sw.js").read_text(encoding="utf-8")
    match = re.search(r"APP_SHELL\s*=\s*\[(.*?)\];", sw_text, re.DOTALL)
    assert match is not None, "APP_SHELL 목록을 찾을 수 없습니다."

    entries = re.findall(r'"([^"]+)"', match.group(1))
    assert len(entries) >= 8
    for entry in entries:
        assert entry.startswith("./"), f"캐시 경로는 상대경로여야 합니다: {entry}"
        rel = entry.removeprefix("./")
        if rel:
            assert (DOCS_DIR / rel).is_file(), f"sw.js APP_SHELL에 없는 파일: {entry}"


def test_index_html_has_no_root_absolute_local_refs() -> None:
    html = (DOCS_DIR / "index.html").read_text(encoding="utf-8")
    # 로컬 asset(href="/..." 또는 src="/...")이 있으면 GitHub Pages 서브경로에서 깨짐
    assert 'href="/' not in html
    assert 'src="/' not in html
    assert "./manifest.webmanifest" in html
    assert "./icons/apple-touch-icon.png" in html
    assert "./js/app.js" in html


def test_no_hardcoded_api_keys_in_docs() -> None:
    for path in DOCS_DIR.rglob("*"):
        if path.is_file() and path.suffix in {".html", ".js", ".css", ".webmanifest"}:
            text = path.read_text(encoding="utf-8")
            assert not re.search(r"AIza[0-9A-Za-z_-]{20,}", text), f"API 키 하드코딩 의심: {path}"
