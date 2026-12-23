/**
 * IndexedDB 기반 모바일 로컬 초안·발행 이력 저장소 + JSON 백업/복원
 */

const DB_NAME = "sharelink_pwa_db";
const DB_VERSION = 1;
const STORE_NAME = "posts";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePost(post) {
  const db = await openDb();
  const now = new Date().toISOString();
  const record = {
    ...post,
    createdAt: post.createdAt || now,
    updatedAt: now,
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPost(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function listPosts() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result || []).sort((a, b) =>
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
      );
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deletePost(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function exportAllPostsJson() {
  const posts = await listPosts();
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: 1,
      posts,
    },
    null,
    2
  );
}

export async function importPostsJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  const posts = Array.isArray(parsed) ? parsed : parsed.posts;
  if (!Array.isArray(posts)) {
    throw new Error("올바른 백업 JSON 파일이 아닙니다.");
  }
  let imported = 0;
  for (const post of posts) {
    if (post && post.id && post.content) {
      await savePost(post);
      imported += 1;
    }
  }
  return imported;
}
