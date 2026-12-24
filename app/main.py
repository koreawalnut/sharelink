"""FastAPI 애플리케이션 및 REST API 엔드포인트."""

from __future__ import annotations

import shutil
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app.config import BASE_DIR, settings
from app.database import PostRepository
from app.schemas import (
    PostRecord,
    PostSummary,
    PostUpdateRequest,
    PreparedPromptResponse,
    UploadedImageInfo,
)
from app.services.ai_service import (
    EXTERNAL_AI_SHORTCUTS,
    build_prompt,
    generate_blog_content,
    parse_external_ai_response,
    parse_keywords,
)
from app.services.image_service import (
    ImageValidationError,
    build_images_zip,
    process_and_save_images,
)
from app.services.naver_formatter import evaluate_compliance, render_outputs
from app.services.toss_client import (
    TossShareLinkClient,
    sanitize_sub_tag,
    validate_sharelink_url,
)


def _enrich_post(post: PostRecord) -> PostRecord:
    post.rendered = render_outputs(
        content=post.content,
        selected_title=post.selected_title,
        images=post.images,
        sharelink_url=post.sharelink_url,
        disclosure_text=post.disclosure_text,
    )
    post.compliance = evaluate_compliance(
        content=post.content,
        selected_title=post.selected_title,
        images=post.images,
        sharelink_url=post.sharelink_url,
        disclosure_text=post.disclosure_text,
        main_keyword=post.main_keyword,
        sub_keywords=post.sub_keywords,
    )
    return post


def create_app(
    *,
    db_path: Path | None = None,
    uploads_dir: Path | None = None,
) -> FastAPI:
    settings.ensure_dirs()
    resolved_uploads = uploads_dir or settings.uploads_dir
    resolved_uploads.mkdir(parents=True, exist_ok=True)
    repo = PostRepository(db_path=db_path)

    app = FastAPI(
        title="토스 쉐어링크 × 네이버 블로그 스튜디오",
        version="0.1.0",
    )

    static_dir = BASE_DIR / "static"
    templates_dir = BASE_DIR / "templates"
    app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")
    templates = Jinja2Templates(directory=str(templates_dir))

    @app.get("/", response_class=HTMLResponse)
    async def index(request: Request) -> HTMLResponse:
        return templates.TemplateResponse(
            request=request,
            name="index.html",
            context={
                "active_provider": settings.resolved_ai_provider(),
                "gemini_configured": bool(settings.gemini_api_key),
                "openai_configured": bool(settings.openai_api_key),
                "default_gemini_model": settings.gemini_model,
                "default_disclosure": settings.default_disclosure,
                "max_image_count": settings.max_image_count,
            },
        )

    @app.get("/uploads/{post_id}/{filename}")
    async def serve_upload(post_id: str, filename: str) -> Response:
        # 경로 이탈(path traversal) 차단
        if "/" in post_id or "\\" in post_id or ".." in post_id:
            raise HTTPException(status_code=400, detail="잘못된 경로입니다.")
        if "/" in filename or "\\" in filename or ".." in filename:
            raise HTTPException(status_code=400, detail="잘못된 파일명입니다.")

        target = (resolved_uploads / post_id / filename).resolve()
        root = resolved_uploads.resolve()
        if not str(target).startswith(str(root)) or not target.is_file():
            raise HTTPException(status_code=404, detail="이미지를 찾을 수 없습니다.")

        return Response(content=target.read_bytes(), media_type="image/jpeg")

    @app.get("/api/health")
    async def health() -> dict:
        toss_client = TossShareLinkClient()
        return {
            "status": "ok",
            "active_provider": settings.resolved_ai_provider(),
            "gemini_configured": bool(settings.gemini_api_key),
            "openai_configured": bool(settings.openai_api_key),
            "toss_api_configured": toss_client.is_configured,
        }

    @app.get("/api/posts", response_model=list[PostSummary])
    async def list_posts() -> list[PostSummary]:
        return repo.list_summaries()

    @app.post("/api/posts/prepare-prompt", response_model=PreparedPromptResponse)
    async def prepare_prompt(
        product_name: str = Form(...),
        category: str = Form("생활용품"),
        price_text: str = Form(""),
        tone: str = Form("honest"),
        user_memo: str = Form(""),
        main_keyword: str = Form(""),
        sub_keywords: str = Form(""),
        search_intent: str = Form(""),
        image_names: str = Form(""),
        image_count: int = Form(3),
    ) -> PreparedPromptResponse:
        clean_name = product_name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="상품명을 입력해 주세요.")

        clean_main = main_keyword.strip() or clean_name
        clean_subs = parse_keywords(sub_keywords)

        names = [n.strip() for n in image_names.splitlines() if n.strip()]
        count = max(1, min(settings.max_image_count, len(names) if names else image_count))
        stub_images = [
            UploadedImageInfo(
                index=idx,
                filename=f"{idx:02d}_photo.jpg",
                original_name=names[idx - 1] if idx - 1 < len(names) else f"사진_{idx}.jpg",
                url="",
                width=1200,
                height=1200,
                size_kb=0.0,
            )
            for idx in range(1, count + 1)
        ]

        prompt_text = build_prompt(
            product_name=clean_name,
            category=category.strip() or "생활용품",
            price_text=price_text.strip(),
            tone=tone.strip() or "honest",
            user_memo=user_memo.strip(),
            images=stub_images,
            main_keyword=clean_main,
            sub_keywords=clean_subs,
            search_intent=search_intent.strip(),
            include_json_template=True,
        )
        return PreparedPromptResponse(
            prompt_text=prompt_text,
            main_keyword=clean_main,
            sub_keywords=clean_subs,
            image_count=count,
            ai_shortcuts=EXTERNAL_AI_SHORTCUTS,
        )

    @app.post("/api/posts/import-result", response_model=PostRecord)
    async def import_external_result(
        product_name: str = Form(...),
        sharelink_url: str = Form(...),
        raw_ai_response: str = Form(...),
        category: str = Form("생활용품"),
        price_text: str = Form(""),
        tone: str = Form("honest"),
        user_memo: str = Form(""),
        main_keyword: str = Form(""),
        sub_keywords: str = Form(""),
        search_intent: str = Form(""),
        sub_tag: str = Form(""),
        disclosure_text: str = Form(""),
        images: list[UploadFile] = File(...),
    ) -> PostRecord:
        clean_name = product_name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="상품명을 입력해 주세요.")

        clean_url = sharelink_url.strip()
        url_ok, _, url_msg = validate_sharelink_url(clean_url)
        if not url_ok:
            raise HTTPException(status_code=400, detail=url_msg)

        post_id = uuid.uuid4().hex[:12]
        raw_files: list[tuple[str, bytes]] = []
        for upload in images:
            data = await upload.read()
            if data:
                raw_files.append((upload.filename or "photo.jpg", data))

        try:
            saved_images = process_and_save_images(
                post_id=post_id,
                raw_files=raw_files,
                uploads_root=resolved_uploads,
            )
        except ImageValidationError as exc:
            shutil.rmtree(resolved_uploads / post_id, ignore_errors=True)
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        try:
            content = parse_external_ai_response(
                raw_ai_response,
                product_name=clean_name,
                images=saved_images,
            )
        except ValueError as exc:
            shutil.rmtree(resolved_uploads / post_id, ignore_errors=True)
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        final_disclosure = disclosure_text.strip() or settings.default_disclosure
        final_sub_tag = sanitize_sub_tag(sub_tag, fallback_prefix=f"naver_{post_id[:6]}")
        selected_title = content.selected_title.strip() or (
            content.title_candidates[0] if content.title_candidates else clean_name
        )

        record = PostRecord(
            id=post_id,
            created_at="",
            updated_at="",
            product_name=clean_name,
            category=category.strip() or "생활용품",
            price_text=price_text.strip(),
            tone=tone.strip() or "honest",
            sharelink_url=clean_url,
            sub_tag=final_sub_tag,
            user_memo=user_memo.strip(),
            disclosure_text=final_disclosure,
            ai_provider="manual-seo",
            main_keyword=main_keyword.strip() or clean_name,
            sub_keywords=parse_keywords(sub_keywords),
            search_intent=search_intent.strip(),
            images=saved_images,
            content=content,
            selected_title=selected_title,
            status="draft",
            published_url="",
        )
        repo.create(record)
        return _enrich_post(record)

    @app.post("/api/posts/generate", response_model=PostRecord)
    async def generate_post(
        product_name: str = Form(...),
        sharelink_url: str = Form(...),
        category: str = Form("생활용품"),
        price_text: str = Form(""),
        tone: str = Form("honest"),
        user_memo: str = Form(""),
        main_keyword: str = Form(""),
        sub_keywords: str = Form(""),
        search_intent: str = Form(""),
        sub_tag: str = Form(""),
        disclosure_text: str = Form(""),
        ai_provider: str = Form("auto"),
        gemini_model: str = Form(""),
        images: list[UploadFile] = File(...),
    ) -> PostRecord:
        clean_name = product_name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="상품명을 입력해 주세요.")

        clean_url = sharelink_url.strip()
        url_ok, _, url_msg = validate_sharelink_url(clean_url)
        if not url_ok:
            raise HTTPException(status_code=400, detail=url_msg)

        post_id = uuid.uuid4().hex[:12]
        raw_files: list[tuple[str, bytes]] = []
        for upload in images:
            data = await upload.read()
            if data:
                raw_files.append((upload.filename or "photo.jpg", data))

        try:
            saved_images = process_and_save_images(
                post_id=post_id,
                raw_files=raw_files,
                uploads_root=resolved_uploads,
            )
        except ImageValidationError as exc:
            shutil.rmtree(resolved_uploads / post_id, ignore_errors=True)
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        clean_main_kw = main_keyword.strip() or clean_name
        clean_sub_kws = parse_keywords(sub_keywords)

        try:
            content, used_provider = generate_blog_content(
                post_id=post_id,
                product_name=clean_name,
                category=category.strip() or "생활용품",
                price_text=price_text.strip(),
                tone=tone.strip() or "honest",
                user_memo=user_memo.strip(),
                images=saved_images,
                main_keyword=clean_main_kw,
                sub_keywords=clean_sub_kws,
                search_intent=search_intent.strip(),
                requested_provider=ai_provider,
                gemini_model=gemini_model.strip() or None,
                uploads_root=resolved_uploads,
            )
        except Exception as exc:
            shutil.rmtree(resolved_uploads / post_id, ignore_errors=True)
            raise HTTPException(
                status_code=500,
                detail=f"AI 리뷰 생성 중 오류가 발생했습니다: {exc}",
            ) from exc

        final_disclosure = disclosure_text.strip() or settings.default_disclosure
        final_sub_tag = sanitize_sub_tag(sub_tag, fallback_prefix=f"naver_{post_id[:6]}")
        selected_title = content.selected_title.strip() or (
            content.title_candidates[0] if content.title_candidates else clean_name
        )

        record = PostRecord(
            id=post_id,
            created_at="",
            updated_at="",
            product_name=clean_name,
            category=category.strip() or "생활용품",
            price_text=price_text.strip(),
            tone=tone.strip() or "honest",
            sharelink_url=clean_url,
            sub_tag=final_sub_tag,
            user_memo=user_memo.strip(),
            disclosure_text=final_disclosure,
            ai_provider=used_provider,
            main_keyword=clean_main_kw,
            sub_keywords=clean_sub_kws,
            search_intent=search_intent.strip(),
            images=saved_images,
            content=content,
            selected_title=selected_title,
            status="draft",
            published_url="",
        )
        repo.create(record)
        return _enrich_post(record)

    @app.get("/api/posts/{post_id}", response_model=PostRecord)
    async def get_post(post_id: str) -> PostRecord:
        record = repo.get(post_id)
        if record is None:
            raise HTTPException(status_code=404, detail="포스팅을 찾을 수 없습니다.")
        return _enrich_post(record)

    @app.put("/api/posts/{post_id}", response_model=PostRecord)
    async def update_post(post_id: str, payload: PostUpdateRequest) -> PostRecord:
        record = repo.get(post_id)
        if record is None:
            raise HTTPException(status_code=404, detail="포스팅을 찾을 수 없습니다.")

        if payload.selected_title is not None:
            record.selected_title = payload.selected_title.strip()
        if payload.sharelink_url is not None:
            url_ok, _, url_msg = validate_sharelink_url(payload.sharelink_url)
            if not url_ok:
                raise HTTPException(status_code=400, detail=url_msg)
            record.sharelink_url = payload.sharelink_url.strip()
        if payload.sub_tag is not None:
            record.sub_tag = sanitize_sub_tag(payload.sub_tag, fallback_prefix=f"naver_{post_id[:6]}")
        if payload.disclosure_text is not None:
            record.disclosure_text = payload.disclosure_text.strip()
        if payload.main_keyword is not None:
            record.main_keyword = payload.main_keyword.strip()
        if payload.sub_keywords is not None:
            record.sub_keywords = parse_keywords(payload.sub_keywords)
        if payload.search_intent is not None:
            record.search_intent = payload.search_intent.strip()
        if payload.status is not None:
            record.status = payload.status
        if payload.published_url is not None:
            record.published_url = payload.published_url.strip()
        if payload.content is not None:
            record.content = payload.content
            if payload.selected_title is None and payload.content.selected_title.strip():
                record.selected_title = payload.content.selected_title.strip()

        repo.update(record)
        return _enrich_post(record)

    @app.delete("/api/posts/{post_id}")
    async def delete_post(post_id: str) -> dict:
        deleted = repo.delete(post_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="포스팅을 찾을 수 없습니다.")
        shutil.rmtree(resolved_uploads / post_id, ignore_errors=True)
        return {"deleted": True, "id": post_id}

    @app.get("/api/posts/{post_id}/images.zip")
    async def download_images_zip(post_id: str) -> Response:
        record = repo.get(post_id)
        if record is None:
            raise HTTPException(status_code=404, detail="포스팅을 찾을 수 없습니다.")

        zip_bytes = build_images_zip(
            post_id=post_id,
            images=record.images,
            photo_sections=record.content.photo_sections,
            uploads_root=resolved_uploads,
        )
        return Response(
            content=zip_bytes,
            media_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="naver_images_{post_id}.zip"'
            },
        )

    return app


app = create_app()
