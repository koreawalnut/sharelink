"""SQLite 기반 초안 및 발행 이력 저장소."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from app.config import settings
from app.schemas import GeneratedBlogContent, PostRecord, PostSummary, UploadedImageInfo


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class PostRepository:
    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or settings.db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS posts (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    product_name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    price_text TEXT NOT NULL,
                    tone TEXT NOT NULL,
                    sharelink_url TEXT NOT NULL,
                    sub_tag TEXT NOT NULL,
                    user_memo TEXT NOT NULL,
                    disclosure_text TEXT NOT NULL,
                    ai_provider TEXT NOT NULL,
                    images_json TEXT NOT NULL,
                    content_json TEXT NOT NULL,
                    selected_title TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'draft',
                    published_url TEXT NOT NULL DEFAULT '',
                    main_keyword TEXT NOT NULL DEFAULT '',
                    sub_keywords_json TEXT NOT NULL DEFAULT '[]',
                    search_intent TEXT NOT NULL DEFAULT ''
                )
                """
            )
            existing_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(posts)").fetchall()
            }
            if "main_keyword" not in existing_cols:
                conn.execute("ALTER TABLE posts ADD COLUMN main_keyword TEXT NOT NULL DEFAULT ''")
            if "sub_keywords_json" not in existing_cols:
                conn.execute(
                    "ALTER TABLE posts ADD COLUMN sub_keywords_json TEXT NOT NULL DEFAULT '[]'"
                )
            if "search_intent" not in existing_cols:
                conn.execute("ALTER TABLE posts ADD COLUMN search_intent TEXT NOT NULL DEFAULT ''")
            conn.commit()

    def create(self, post: PostRecord) -> PostRecord:
        now = _utc_now_iso()
        post.created_at = post.created_at or now
        post.updated_at = now
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO posts (
                    id, created_at, updated_at, product_name, category, price_text,
                    tone, sharelink_url, sub_tag, user_memo, disclosure_text,
                    ai_provider, images_json, content_json, selected_title,
                    status, published_url, main_keyword, sub_keywords_json, search_intent
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    post.id,
                    post.created_at,
                    post.updated_at,
                    post.product_name,
                    post.category,
                    post.price_text,
                    post.tone,
                    post.sharelink_url,
                    post.sub_tag,
                    post.user_memo,
                    post.disclosure_text,
                    post.ai_provider,
                    json.dumps([img.model_dump() for img in post.images], ensure_ascii=False),
                    post.content.model_dump_json(),
                    post.selected_title,
                    post.status,
                    post.published_url,
                    post.main_keyword,
                    json.dumps(post.sub_keywords, ensure_ascii=False),
                    post.search_intent,
                ),
            )
            conn.commit()
        return post

    def get(self, post_id: str) -> PostRecord | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM posts WHERE id = ?", (post_id,)).fetchone()
        if row is None:
            return None
        return self._row_to_record(row)

    def list_summaries(self, limit: int = 50) -> list[PostSummary]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM posts ORDER BY updated_at DESC LIMIT ?", (limit,)
            ).fetchall()
        summaries: list[PostSummary] = []
        for row in rows:
            images = json.loads(row["images_json"])
            thumb = images[0]["url"] if images else ""
            summaries.append(
                PostSummary(
                    id=row["id"],
                    created_at=row["created_at"],
                    updated_at=row["updated_at"],
                    product_name=row["product_name"],
                    selected_title=row["selected_title"],
                    category=row["category"],
                    sub_tag=row["sub_tag"],
                    ai_provider=row["ai_provider"],
                    status=row["status"],
                    published_url=row["published_url"],
                    image_count=len(images),
                    thumbnail_url=thumb,
                )
            )
        return summaries

    def update(self, post: PostRecord) -> PostRecord:
        post.updated_at = _utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE posts
                SET updated_at = ?,
                    sharelink_url = ?,
                    sub_tag = ?,
                    disclosure_text = ?,
                    content_json = ?,
                    selected_title = ?,
                    status = ?,
                    published_url = ?,
                    main_keyword = ?,
                    sub_keywords_json = ?,
                    search_intent = ?
                WHERE id = ?
                """,
                (
                    post.updated_at,
                    post.sharelink_url,
                    post.sub_tag,
                    post.disclosure_text,
                    post.content.model_dump_json(),
                    post.selected_title,
                    post.status,
                    post.published_url,
                    post.main_keyword,
                    json.dumps(post.sub_keywords, ensure_ascii=False),
                    post.search_intent,
                    post.id,
                ),
            )
            conn.commit()
        return post

    def delete(self, post_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM posts WHERE id = ?", (post_id,))
            conn.commit()
            return cur.rowcount > 0

    @staticmethod
    def _row_to_record(row: sqlite3.Row) -> PostRecord:
        images = [UploadedImageInfo.model_validate(item) for item in json.loads(row["images_json"])]
        content = GeneratedBlogContent.model_validate_json(row["content_json"])
        row_keys = set(row.keys())
        sub_keywords_raw = row["sub_keywords_json"] if "sub_keywords_json" in row_keys else "[]"
        return PostRecord(
            id=row["id"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            product_name=row["product_name"],
            category=row["category"],
            price_text=row["price_text"],
            tone=row["tone"],
            sharelink_url=row["sharelink_url"],
            sub_tag=row["sub_tag"],
            user_memo=row["user_memo"],
            disclosure_text=row["disclosure_text"],
            ai_provider=row["ai_provider"],
            main_keyword=row["main_keyword"] if "main_keyword" in row_keys else "",
            sub_keywords=json.loads(sub_keywords_raw or "[]"),
            search_intent=row["search_intent"] if "search_intent" in row_keys else "",
            images=images,
            content=content,
            selected_title=row["selected_title"],
            status=row["status"],
            published_url=row["published_url"],
        )
