import {
  clearVault,
  getVaultMeta,
  loadPrefs,
  saveApiKeyPlain,
  saveApiKeyWithPin,
  saveDemoMode,
  savePrefs,
  unlockVault,
} from "./crypto.js";
import {
  buildMobileCopyBlocks,
  buildPcHtml,
  evaluateCompliance,
  sanitizeSubTag,
  validateSharelinkUrl,
} from "./formatter.js";
import {
  buildSeoPrompt,
  generateDemoContent,
  generateWithGemini,
  parseExternalAiResponse,
  parseKeywords,
  testGeminiApiKey,
} from "./gemini.js";
import { preparePhotoForUpload } from "./image.js";
import { deletePost, exportAllPostsJson, importPostsJson, listPosts, savePost } from "./storage.js";

const MAX_PHOTOS = 8;
const VIEW_MODE_KEY = "sharelink_view_mode_v1";

const state = {
  apiKey: "",
  mode: "demo",
  viewMode: "mobile", // 'mobile' | 'pc'
  pcCopySubTab: "preview", // 'preview' | 'steps'
  prefs: loadPrefs(),
  pendingPhotos: [],
  currentPost: null,
  currentBlocks: null,
  deferredInstallPrompt: null,
};

const $ = (id) => document.getElementById(id);

let toastTimer = null;
function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function copyText(text, label = "복사") {
  const val = String(text || "");
  if (!val) {
    showToast("복사할 내용이 비어 있습니다.");
    return false;
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(val);
      showToast(`✓ ${label} 완료!`);
      return true;
    }
  } catch {
    // fallback below
  }

  const ta = document.createElement("textarea");
  ta.value = val;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, val.length);
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  showToast(ok ? `✓ ${label} 완료!` : "복사에 실패했습니다. 직접 길게 눌러 복사해 주세요.");
  return ok;
}

async function copyRichHtml(htmlStr, plainStr) {
  if (navigator.clipboard && window.ClipboardItem) {
    try {
      const item = new ClipboardItem({
        "text/html": new Blob([htmlStr], { type: "text/html" }),
        "text/plain": new Blob([plainStr], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      // fallback below
    }
  }
  const holder = document.createElement("div");
  holder.style.position = "fixed";
  holder.style.left = "-9999px";
  holder.innerHTML = htmlStr;
  document.body.appendChild(holder);
  const range = document.createRange();
  range.selectNodeContents(holder);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const ok = document.execCommand("copy");
  sel.removeAllRanges();
  document.body.removeChild(holder);
  return ok;
}

// ---------- Mobile vs PC View Mode ----------
function detectInitialViewMode() {
  const saved = localStorage.getItem(VIEW_MODE_KEY);
  if (saved === "pc" || saved === "mobile") return saved;
  return window.innerWidth >= 1024 ? "pc" : "mobile";
}

function applyViewMode(mode, { persist = false } = {}) {
  state.viewMode = mode === "pc" ? "pc" : "mobile";
  document.body.dataset.viewMode = state.viewMode;
  if (persist) {
    localStorage.setItem(VIEW_MODE_KEY, state.viewMode);
  }
  document.querySelectorAll(".view-toggle-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.setView === state.viewMode);
  });
  syncPcCopySubTab();
}

function syncPcCopySubTab() {
  const previewWrap = $("pc-preview-wrap");
  const stepsWrap = $("step-cards-container");
  if (!previewWrap || !stepsWrap) return;

  if (state.viewMode === "pc") {
    previewWrap.classList.toggle("hidden", state.pcCopySubTab !== "preview");
    stepsWrap.classList.toggle("hidden", state.pcCopySubTab !== "steps");
  } else {
    previewWrap.classList.add("hidden");
    stepsWrap.classList.remove("hidden");
  }
  document.querySelectorAll(".pc-subtab").forEach((b) => {
    b.classList.toggle("active", b.dataset.pcSub === state.pcCopySubTab);
  });
}

document.querySelectorAll(".view-toggle-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const next = btn.dataset.setView;
    applyViewMode(next, { persist: true });
    showToast(
      next === "pc"
        ? "💻 PC 모드로 전환했습니다 (스마트에디터 ONE 서식 복사 지원)"
        : "📱 모바일 모드로 전환했습니다 (네이버 블로그 앱 STEP별 복사)"
    );
  });
});

document.querySelectorAll(".pc-subtab").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.pcCopySubTab = btn.dataset.pcSub || "preview";
    syncPcCopySubTab();
  });
});

function switchTab(tabName) {
  document.querySelectorAll(".tab-view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll(".nav-btn, .pc-nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.nav === tabName);
  });
  const target = $(`tab-${tabName}`);
  if (target) target.classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function selectGenMode(mode) {
  document.querySelectorAll(".gen-mode-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.genMode === mode);
  });
  document.querySelectorAll(".gen-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `gen-panel-${mode}`);
  });
}

document.querySelectorAll(".gen-mode-tab").forEach((btn) => {
  btn.addEventListener("click", () => selectGenMode(btn.dataset.genMode));
});

function updateHeaderStatus() {
  const pill = $("mode-pill");
  const lockBtn = $("btn-lock-app");
  if (state.apiKey) {
    pill.textContent = `Gemini · ${state.prefs.model.replace("gemini-", "")}`;
    pill.className = "pill pill-gemini";
  } else {
    pill.textContent = "수동/데모";
    pill.className = "pill pill-demo";
  }
  const meta = getVaultMeta();
  lockBtn.classList.toggle("hidden", meta.mode !== "pin");
}

function enterApp({ mode, apiKey }) {
  state.mode = mode;
  state.apiKey = apiKey || "";
  $("screen-gate").classList.add("hidden");
  $("app-shell").classList.remove("hidden");
  applyViewMode(detectInitialViewMode());
  // PC이거나 API 키가 없으면 기본으로 '비용 0원 SEO 프롬프트' 탭 활성화, 모바일+API 키가 있으면 API 탭 활성화
  if (state.viewMode === "mobile" && state.apiKey) {
    selectGenMode("api");
  } else {
    selectGenMode("manual");
  }
  updateHeaderStatus();
  syncSettingsUi();
  refreshHistory();
}

function showGate() {
  const meta = getVaultMeta();
  $("app-shell").classList.add("hidden");
  $("screen-gate").classList.remove("hidden");

  if (!meta.configured) {
    $("gate-setup").classList.remove("hidden");
    $("gate-unlock").classList.add("hidden");
    return;
  }

  if (meta.mode === "pin") {
    $("gate-setup").classList.add("hidden");
    $("gate-unlock").classList.remove("hidden");
    $("unlock-pin").value = "";
    $("unlock-error").classList.add("hidden");
    setTimeout(() => $("unlock-pin").focus(), 100);
    return;
  }

  unlockVault()
    .then((res) => enterApp(res))
    .catch(() => {
      $("gate-setup").classList.remove("hidden");
      $("gate-unlock").classList.add("hidden");
    });
}

// ---------- Gate handlers ----------
$("setup-use-pin").addEventListener("change", (e) => {
  $("setup-pin-wrap").classList.toggle("hidden", !e.target.checked);
});

$("btn-setup-save").addEventListener("click", async () => {
  const key = $("setup-api-key").value.trim();
  const usePin = $("setup-use-pin").checked;
  const pin = $("setup-pin").value.trim();
  try {
    if (usePin) {
      await saveApiKeyWithPin(key, pin);
      enterApp({ mode: "pin", apiKey: key });
      showToast("PIN으로 암호화해 안전하게 저장했습니다.");
    } else {
      saveApiKeyPlain(key);
      enterApp({ mode: "plain", apiKey: key });
      showToast("현재 기기에 API 키를 저장했습니다.");
    }
  } catch (err) {
    showToast(err.message);
  }
});

$("btn-setup-demo").addEventListener("click", () => {
  saveDemoMode();
  enterApp({ mode: "demo", apiKey: "" });
  showToast("비용 0원 SEO 프롬프트 / 데모 모드로 시작합니다.");
});

async function handleUnlock() {
  const pin = $("unlock-pin").value.trim();
  const errEl = $("unlock-error");
  errEl.classList.add("hidden");
  try {
    const res = await unlockVault(pin);
    enterApp(res);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

$("btn-unlock").addEventListener("click", handleUnlock);
$("unlock-pin").addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleUnlock();
});

$("btn-unlock-demo").addEventListener("click", () => {
  enterApp({ mode: "demo", apiKey: "" });
  showToast("수동 SEO 프롬프트 / 데모 모드로 열었습니다.");
});

$("btn-reset-vault").addEventListener("click", () => {
  if (!confirm("저장된 API 키와 PIN 잠금을 초기화할까요? (작성된 리뷰 이력은 유지됩니다)")) return;
  clearVault();
  showGate();
});

$("btn-lock-app").addEventListener("click", () => {
  state.apiKey = "";
  showGate();
  showToast("앱을 잠갔습니다.");
});

// ---------- Photo upload (Camera, Gallery & PC Drag-Drop) ----------
async function handleFilesAdded(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  for (const file of files) {
    if (state.pendingPhotos.length >= MAX_PHOTOS) {
      showToast(`사진은 최대 ${MAX_PHOTOS}장까지 선택할 수 있습니다.`);
      break;
    }
    try {
      const prepared = await preparePhotoForUpload(file, state.pendingPhotos.length + 1);
      state.pendingPhotos.push(prepared);
    } catch (err) {
      showToast(err.message);
    }
  }
  reindexPendingPhotos();
  renderPendingPhotos();
}

function reindexPendingPhotos() {
  state.pendingPhotos.forEach((p, idx) => {
    p.index = idx + 1;
  });
}

function renderPendingPhotos() {
  $("photo-count-badge").textContent = `${state.pendingPhotos.length} / ${MAX_PHOTOS}장`;
  const grid = $("photo-grid");
  grid.innerHTML = "";
  state.pendingPhotos.forEach((p, idx) => {
    const tile = document.createElement("div");
    tile.className = "photo-tile";
    tile.innerHTML = `
      <img src="${p.thumbDataUrl}" alt="사진 ${p.index}" />
      <div class="photo-tile-bar">
        <span>사진 ${p.index}</span>
        <div>
          <button type="button" data-mv="-1">←</button>
          <button type="button" data-mv="1">→</button>
          <button type="button" data-del="1">✕</button>
        </div>
      </div>
    `;
    tile.querySelector('[data-mv="-1"]').addEventListener("click", () => {
      if (idx === 0) return;
      [state.pendingPhotos[idx - 1], state.pendingPhotos[idx]] = [
        state.pendingPhotos[idx],
        state.pendingPhotos[idx - 1],
      ];
      reindexPendingPhotos();
      renderPendingPhotos();
    });
    tile.querySelector('[data-mv="1"]').addEventListener("click", () => {
      if (idx === state.pendingPhotos.length - 1) return;
      [state.pendingPhotos[idx + 1], state.pendingPhotos[idx]] = [
        state.pendingPhotos[idx],
        state.pendingPhotos[idx + 1],
      ];
      reindexPendingPhotos();
      renderPendingPhotos();
    });
    tile.querySelector('[data-del="1"]').addEventListener("click", () => {
      state.pendingPhotos.splice(idx, 1);
      reindexPendingPhotos();
      renderPendingPhotos();
    });
    grid.appendChild(tile);
  });
}

$("btn-camera").addEventListener("click", () => $("input-camera").click());
$("btn-gallery").addEventListener("click", () => $("input-gallery").click());
$("input-camera").addEventListener("change", (e) => {
  handleFilesAdded(e.target.files);
  e.target.value = "";
});
$("input-gallery").addEventListener("change", (e) => {
  handleFilesAdded(e.target.files);
  e.target.value = "";
});

const pcDropzone = $("pc-dropzone");
pcDropzone.addEventListener("click", () => $("input-gallery").click());
pcDropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  pcDropzone.classList.add("dragover");
});
pcDropzone.addEventListener("dragleave", () => pcDropzone.classList.remove("dragover"));
pcDropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  pcDropzone.classList.remove("dragover");
  handleFilesAdded(e.dataTransfer.files);
});

$("btn-paste-link").addEventListener("click", async () => {
  try {
    const txt = await navigator.clipboard.readText();
    if (txt) {
      $("f-link").value = txt.trim();
      showToast("클립보드 링크를 붙여넣었습니다.");
    }
  } catch {
    showToast("링크 칸을 길게 눌러 직접 붙여넣어 주세요.");
  }
});

document.querySelectorAll(".chip[data-memo]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const snippet = btn.dataset.memo || "";
    const cur = $("f-memo").value.trim();
    $("f-memo").value = cur ? `${cur}\n- ${snippet}` : `- ${snippet}`;
    $("f-memo").focus();
  });
});

function readCreateFormValues() {
  const productName = $("f-product").value.trim();
  const sharelinkUrl = $("f-link").value.trim();
  const category = $("f-category").value;
  const priceText = $("f-price").value.trim();
  const tone = $("f-tone").value;
  const userMemo = $("f-memo").value.trim();
  const mainKeyword = $("f-main-kw").value.trim() || productName;
  const subKeywords = parseKeywords($("f-sub-kws").value);
  const searchIntent = $("f-intent").value.trim();
  return {
    productName,
    sharelinkUrl,
    category,
    priceText,
    tone,
    userMemo,
    mainKeyword,
    subKeywords,
    searchIntent,
  };
}

function clearCreateForm() {
  state.pendingPhotos = [];
  renderPendingPhotos();
  $("f-product").value = "";
  $("f-link").value = "";
  $("f-price").value = "";
  $("f-memo").value = "";
  $("f-main-kw").value = "";
  $("f-sub-kws").value = "";
  $("f-intent").value = "";
  $("out-seo-prompt").value = "";
  $("in-ai-json").value = "";
}

// ---------- Mode A: API 비용 0원 · SEO 프롬프트 생성 & 외부 AI JSON 가져오기 ----------
$("btn-build-seo-prompt").addEventListener("click", async () => {
  const form = readCreateFormValues();
  if (!form.productName) {
    showToast("먼저 상품명을 입력해 주세요.");
    $("f-product").focus();
    return;
  }

  const prompt = buildSeoPrompt({
    productName: form.productName,
    category: form.category,
    priceText: form.priceText,
    tone: form.tone,
    userMemo: form.userMemo,
    photos: state.pendingPhotos,
    mainKeyword: form.mainKeyword,
    subKeywords: form.subKeywords,
    searchIntent: form.searchIntent,
    includeJsonTemplate: true,
  });

  $("out-seo-prompt").value = prompt;
  await copyText(prompt, "SEO 프롬프트 복사 (웹 AI에 사진과 붙여넣으세요)");
});

$("btn-paste-ai-json").addEventListener("click", async () => {
  try {
    const txt = await navigator.clipboard.readText();
    if (txt) {
      $("in-ai-json").value = txt;
      showToast("AI 응답을 붙여넣었습니다.");
    }
  } catch {
    showToast("입력창을 클릭해 Ctrl+V로 직접 붙여넣어 주세요.");
  }
});

$("btn-apply-ai-json").addEventListener("click", async () => {
  const form = readCreateFormValues();
  if (!form.productName) {
    showToast("상품명을 입력해 주세요.");
    return;
  }
  const urlCheck = validateSharelinkUrl(form.sharelinkUrl);
  if (!urlCheck.valid) {
    showToast(urlCheck.message);
    $("f-link").focus();
    return;
  }
  const rawJson = $("in-ai-json").value.trim();
  if (!rawJson) {
    showToast("웹 AI가 생성한 JSON 응답을 ②번 입력창에 붙여넣어 주세요.");
    $("in-ai-json").focus();
    return;
  }

  try {
    const content = parseExternalAiResponse(rawJson, form.productName, state.pendingPhotos);
    const post = {
      id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ...form,
      subTag: sanitizeSubTag(""),
      disclosureText: state.prefs.disclosureText,
      engine: "manual-seo",
      selectedTitle: content.selected_title || content.title_candidates?.[0] || form.productName,
      status: "draft",
      publishedUrl: "",
      photos: state.pendingPhotos.map((p) => ({
        index: p.index,
        name: p.name,
        width: p.width,
        height: p.height,
        thumbDataUrl: p.thumbDataUrl,
      })),
      content,
    };

    const saved = await savePost(post);
    clearCreateForm();
    renderCopyWorkspace(saved);
    await refreshHistory();
    switchTab("copy");
    showToast("외부 AI 결과가 적용되었습니다! SEO·약관 점수를 확인해 보세요.");
  } catch (err) {
    showToast(err.message || "JSON 적용 중 오류가 발생했습니다.");
  }
});

// ---------- Mode B: Gemini API / Demo Auto-Generate ----------
$("btn-generate").addEventListener("click", async () => {
  if (!state.pendingPhotos.length) {
    showToast("상품 사진을 최소 1장 이상 찍거나 선택해 주세요.");
    return;
  }
  const form = readCreateFormValues();
  if (!form.productName) {
    showToast("상품명을 입력해 주세요.");
    $("f-product").focus();
    return;
  }
  const urlCheck = validateSharelinkUrl(form.sharelinkUrl);
  if (!urlCheck.valid) {
    showToast(urlCheck.message);
    $("f-link").focus();
    return;
  }

  const btn = $("btn-generate");
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = state.apiKey ? "⏳ Gemini가 사진을 분석해 SEO 리뷰 작성 중..." : "⏳ 데모 초안 생성 중...";

  try {
    let content;
    let engine;
    if (state.apiKey) {
      content = await generateWithGemini({
        apiKey: state.apiKey,
        model: state.prefs.model,
        ...form,
        photos: state.pendingPhotos,
      });
      engine = state.prefs.model;
    } else {
      content = generateDemoContent({
        ...form,
        photos: state.pendingPhotos,
      });
      engine = "demo";
    }

    const post = {
      id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ...form,
      subTag: sanitizeSubTag(""),
      disclosureText: state.prefs.disclosureText,
      engine,
      selectedTitle: content.selected_title || content.title_candidates?.[0] || form.productName,
      status: "draft",
      publishedUrl: "",
      photos: state.pendingPhotos.map((p) => ({
        index: p.index,
        name: p.name,
        width: p.width,
        height: p.height,
        thumbDataUrl: p.thumbDataUrl,
      })),
      content,
    };

    const saved = await savePost(post);
    clearCreateForm();
    renderCopyWorkspace(saved);
    await refreshHistory();
    switchTab("copy");
    showToast("SEO 리뷰 초안이 완성되었습니다!");
  } catch (err) {
    showToast(err.message || "생성 중 오류가 발생했습니다.");
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

// ---------- Copy & Review Workspace (Mobile + PC) ----------
function renderComplianceInto(listEl, notesEl, scoreEl, statsEl, post, report) {
  scoreEl.textContent = `${report.score}점${scoreEl.tagName === "BUTTON" ? " ▾" : ""}`;
  scoreEl.className = `score-badge ${!report.readyToPublish ? "error" : report.score < 85 ? "warn" : ""}`;
  statsEl.textContent = `공백 제외 ${report.charCount}자 · 약 ${report.estimatedReadMin}분 · ${post.engine}`;

  listEl.innerHTML = report.checks
    .map((chk) => {
      const ico = chk.level === "ok" ? "✅" : chk.level === "warn" ? "⚠️" : "❌";
      return `<li class="${chk.level}"><strong>${ico} ${escapeHtml(chk.label)}</strong><div>${escapeHtml(
        chk.message
      )}</div></li>`;
    })
    .join("");

  const notes = post.content.needs_user_check || [];
  if (notes.length) {
    notesEl.classList.remove("hidden");
    notesEl.innerHTML = `<strong>🔍 발행 전 확인 사항</strong><br/>${notes
      .map((n) => `• ${escapeHtml(n)}`)
      .join("<br/>")}`;
  } else {
    notesEl.classList.add("hidden");
  }
}

function renderCopyWorkspace(post) {
  state.currentPost = post;
  const blocks = buildMobileCopyBlocks(post);
  state.currentBlocks = blocks;
  const report = evaluateCompliance(post);

  $("copy-empty").classList.add("hidden");
  $("copy-workspace").classList.remove("hidden");

  $("ws-product-name").textContent = post.productName;
  $("pc-ws-product-name").textContent = `SEO · 약관 점검 (${post.productName})`;

  renderComplianceInto(
    $("ws-compliance-list"),
    $("ws-needs-check"),
    $("btn-toggle-compliance"),
    $("ws-stats"),
    post,
    report
  );
  renderComplianceInto(
    $("pc-compliance-list"),
    $("pc-needs-check"),
    $("pc-score-badge"),
    $("pc-ws-stats"),
    post,
    report
  );

  // PC Preview HTML
  $("pc-preview-article").innerHTML = buildPcHtml(post, { mode: "preview" });

  $("btn-share-all").classList.toggle("hidden", typeof navigator.share !== "function");

  // Step 1: Title
  $("ed-title").value = post.selectedTitle || "";
  const candWrap = $("ws-title-candidates");
  candWrap.innerHTML = "";
  (post.content.title_candidates || []).forEach((cand, idx) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cand-btn";
    b.textContent = `후보 ${idx + 1}: ${cand}`;
    b.addEventListener("click", () => {
      $("ed-title").value = cand;
    });
    candWrap.appendChild(b);
  });

  // Step 2: Disclosure + Intro
  $("ed-disclosure").value = post.disclosureText || "";
  $("ed-intro-block").value = blocks.introText;

  // Step 3: Photo cards
  const photoCardsWrap = $("ws-photo-cards");
  photoCardsWrap.innerHTML = "";
  blocks.photoBlocks.forEach((pb) => {
    const card = document.createElement("div");
    card.className = "card step-card";
    card.dataset.photoIndex = String(pb.imageIndex);
    card.innerHTML = `
      <div class="step-head">
        <label class="step-check">
          <input type="checkbox" class="done-chk" />
          <span class="step-num">STEP 3-${pb.imageIndex}</span>
          <strong>사진 ${pb.imageIndex} 설명</strong>
        </label>
        <button type="button" class="btn btn-sm btn-naver btn-copy-photo-sec">📋 사진 ${pb.imageIndex} 복사</button>
      </div>
      <div class="photo-copy-head">
        ${pb.thumbDataUrl ? `<img src="${pb.thumbDataUrl}" alt="사진 ${pb.imageIndex}" />` : ""}
        <div>
          <strong class="small">갤러리/폴더에서 이 사진을 먼저 삽입하세요</strong>
          <div class="muted tiny">캡션: ${escapeHtml(pb.caption)}</div>
        </div>
      </div>
      <textarea class="ed-photo-block" rows="5">${escapeHtml(pb.copyText)}</textarea>
    `;
    const chk = card.querySelector(".done-chk");
    chk.addEventListener("change", () => card.classList.toggle("is-done", chk.checked));
    card.querySelector(".btn-copy-photo-sec").addEventListener("click", async () => {
      const txt = card.querySelector(".ed-photo-block").value;
      if (await copyText(txt, `사진 ${pb.imageIndex} 설명 복사`)) {
        chk.checked = true;
        card.classList.add("is-done");
      }
    });
    photoCardsWrap.appendChild(card);
  });

  // Step 4, 5, 6
  $("ed-summary-block").value = blocks.summaryText;
  $("ed-sharelink").value = post.sharelinkUrl || "";
  $("ed-link-block").value = blocks.linkBlockText;
  $("ed-tags").value = blocks.tagsComma;
  $("ed-threads").value = blocks.threadsPost;

  // SEO & Status
  $("ed-main-kw").value = post.mainKeyword || "";
  $("ed-sub-kws").value = (post.subKeywords || []).join(", ");
  $("ed-status").value = post.status || "draft";
  $("ed-subtag").value = post.subTag || "";
  $("ed-published-url").value = post.publishedUrl || "";

  document.querySelectorAll("#step-cards-container .step-card").forEach((card) => {
    card.classList.remove("is-done");
    const chk = card.querySelector(".done-chk");
    if (chk) chk.checked = false;
  });

  syncPcCopySubTab();
}

document.querySelectorAll("#step-cards-container > .step-card .done-chk").forEach((chk) => {
  chk.addEventListener("change", () => {
    chk.closest(".step-card").classList.toggle("is-done", chk.checked);
  });
});

$("btn-toggle-compliance").addEventListener("click", () => {
  $("compliance-drawer").classList.toggle("hidden");
});

function buildLiveFullTextFromEditors() {
  const parts = [$("ed-intro-block").value.trim(), ""];
  document.querySelectorAll("#ws-photo-cards .step-card").forEach((card) => {
    const idx = card.dataset.photoIndex;
    const txt = card.querySelector(".ed-photo-block").value.trim();
    parts.push(`[📷 여기에 사진 ${idx} 삽입]`, txt, "");
  });
  parts.push("──────────", "", $("ed-summary-block").value.trim(), "", $("ed-link-block").value.trim());
  const tags = $("ed-tags")
    .value.split(",")
    .map((t) => t.replace(/^#/, "").trim())
    .filter(Boolean);
  if (tags.length) {
    parts.push("", tags.map((t) => `#${t.replace(/\s+/g, "")}`).join(" "));
  }
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function updateLiveLinkBlock() {
  if (!state.currentPost) return;
  const cta = state.currentPost.content.cta_label || "👉 토스쇼핑에서 상품 상세 보기";
  const url = $("ed-sharelink").value.trim();
  const disc = $("ed-disclosure").value.trim();
  const lines = [cta, url];
  if (disc) lines.push("", `※ ${disc}`);
  $("ed-link-block").value = lines.join("\n").trim();
}

$("ed-sharelink").addEventListener("input", updateLiveLinkBlock);
$("ed-disclosure").addEventListener("input", updateLiveLinkBlock);

async function persistCurrentEdits() {
  if (!state.currentPost) return;
  const post = structuredClone(state.currentPost);
  post.selectedTitle = $("ed-title").value.trim() || post.selectedTitle;
  post.disclosureText = $("ed-disclosure").value.trim();
  post.sharelinkUrl = $("ed-sharelink").value.trim();
  post.mainKeyword = $("ed-main-kw").value.trim();
  post.subKeywords = parseKeywords($("ed-sub-kws").value);
  post.status = $("ed-status").value;
  post.subTag = sanitizeSubTag($("ed-subtag").value);
  post.publishedUrl = $("ed-published-url").value.trim();

  post.customIntroText = $("ed-intro-block").value.trim();
  post.customSummaryText = $("ed-summary-block").value.trim();

  document.querySelectorAll("#ws-photo-cards .step-card").forEach((card) => {
    const idx = Number(card.dataset.photoIndex);
    const sec = post.content.photo_sections.find((s) => s.image_index === idx);
    if (!sec) return;
    const rawParas = card
      .querySelector(".ed-photo-block")
      .value.split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);
    const body = [];
    for (const para of rawParas) {
      if (para.startsWith("■ ")) {
        sec.subheading = para.slice(2).trim();
      } else if (para.startsWith("(") && para.endsWith(")")) {
        sec.caption = para.slice(1, -1).trim();
      } else {
        body.push(para);
      }
    }
    if (body.length) sec.body_paragraphs = body;
  });

  post.content.tags = $("ed-tags")
    .value.split(",")
    .map((t) => t.replace(/^#/, "").trim())
    .filter(Boolean);
  post.content.threads_post = $("ed-threads").value.trim();

  const saved = await savePost(post);
  renderCopyWorkspace(saved);
  await refreshHistory();
  showToast("수정사항을 저장하고 SEO·약관 점수를 갱신했습니다.");
}

$("btn-save-post").addEventListener("click", persistCurrentEdits);
$("btn-save-post-pc").addEventListener("click", persistCurrentEdits);
$("btn-save-status").addEventListener("click", persistCurrentEdits);

// PC SmartEditor ONE Rich HTML Copy
$("btn-copy-pc-html").addEventListener("click", async () => {
  if (!state.currentPost) return;
  const withGuides = $("chk-pc-photo-guides").checked;
  const htmlStr = buildPcHtml(state.currentPost, {
    mode: withGuides ? "smarteditor_with_guides" : "smarteditor_clean",
  });
  const ok = await copyRichHtml(htmlStr, buildLiveFullTextFromEditors());
  showToast(
    ok
      ? "✓ 서식 복사 완료! PC 네이버 스마트에디터 ONE에 Ctrl+V로 붙여넣으세요."
      : "서식 복사에 실패했습니다. 브라우저 클립보드 권한을 확인해 주세요."
  );
});

$("btn-copy-pc-title").addEventListener("click", () =>
  copyText($("ed-title").value.trim(), "제목 복사")
);
$("btn-copy-all").addEventListener("click", () =>
  copyText(buildLiveFullTextFromEditors(), "전체 본문 복사")
);
$("btn-copy-all-pc").addEventListener("click", () =>
  copyText(buildLiveFullTextFromEditors(), "전체 일반 텍스트 복사")
);

$("btn-share-all").addEventListener("click", async () => {
  if (typeof navigator.share !== "function") return;
  try {
    await navigator.share({
      title: $("ed-title").value.trim(),
      text: buildLiveFullTextFromEditors(),
    });
  } catch {
    // 사용자 취소
  }
});

function bindStepCopy(btnId, getTextFn, label) {
  $(btnId).addEventListener("click", async () => {
    const ok = await copyText(getTextFn(), label);
    if (ok) {
      const card = $(btnId).closest(".step-card");
      if (card) {
        const chk = card.querySelector(".done-chk");
        if (chk) chk.checked = true;
        card.classList.add("is-done");
      }
    }
  });
}

bindStepCopy("btn-copy-title", () => $("ed-title").value.trim(), "제목 복사");
bindStepCopy("btn-copy-intro", () => $("ed-intro-block").value.trim(), "도입부 복사");
bindStepCopy("btn-copy-summary", () => $("ed-summary-block").value.trim(), "후반부 복사");
bindStepCopy("btn-copy-url-only", () => $("ed-sharelink").value.trim(), "쉐어링크 URL 복사");
bindStepCopy("btn-copy-link-block", () => $("ed-link-block").value.trim(), "안내+링크 복사");
bindStepCopy("btn-copy-tags", () => $("ed-tags").value.trim(), "태그 복사");
bindStepCopy(
  "btn-copy-hashtags",
  () =>
    $("ed-tags")
      .value.split(",")
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean)
      .map((t) => `#${t.replace(/\s+/g, "")}`)
      .join(" "),
  "해시태그 복사"
);
$("btn-copy-threads").addEventListener("click", () =>
  copyText($("ed-threads").value.trim(), "스레드 홍보글 복사")
);

// ---------- History ----------
async function refreshHistory() {
  const posts = await listPosts();
  const wrap = $("history-list");
  if (!posts.length) {
    wrap.innerHTML = `<div class="empty-card muted small">저장된 리뷰 이력이 없습니다.</div>`;
    return;
  }
  wrap.innerHTML = "";
  posts.forEach((p) => {
    const item = document.createElement("div");
    item.className = "history-item";
    const thumb = p.photos?.[0]?.thumbDataUrl || "";
    const statusCls = p.status === "published" ? "status-published" : "status-draft";
    const statusText = p.status === "published" ? "발행완료" : "초안";
    const dateStr = (p.updatedAt || "").slice(0, 10);

    item.innerHTML = `
      ${thumb ? `<img src="${thumb}" alt="" />` : ""}
      <div class="history-meta">
        <div class="history-title">${escapeHtml(p.selectedTitle || p.productName)}</div>
        <div class="history-sub">
          <span class="status-badge ${statusCls}">${statusText}</span>
          <span>사진 ${(p.photos || []).length}장</span>
          <span>${escapeHtml(p.engine || "")}</span>
          <span>${escapeHtml(dateStr)}</span>
        </div>
      </div>
      <button type="button" class="btn btn-xs btn-danger-outline btn-del-post">삭제</button>
    `;
    item.addEventListener("click", (e) => {
      if (e.target.closest(".btn-del-post")) return;
      renderCopyWorkspace(p);
      switchTab("copy");
    });
    item.querySelector(".btn-del-post").addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm(`"${p.selectedTitle || p.productName}" 이력을 삭제할까요?`)) return;
      await deletePost(p.id);
      if (state.currentPost?.id === p.id) {
        state.currentPost = null;
        $("copy-workspace").classList.add("hidden");
        $("copy-empty").classList.remove("hidden");
      }
      await refreshHistory();
      showToast("삭제했습니다.");
    });
    wrap.appendChild(item);
  });
}

$("btn-export-json").addEventListener("click", async () => {
  const json = await exportAllPostsJson();
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sharelink_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("백업 JSON 파일을 다운로드했습니다.");
});

$("btn-import-json").addEventListener("click", () => $("input-import-json").click());
$("input-import-json").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const txt = await file.text();
    const count = await importPostsJson(txt);
    await refreshHistory();
    showToast(`${count}건의 리뷰 이력을 복원했습니다.`);
  } catch (err) {
    showToast(err.message || "복원에 실패했습니다.");
  }
});

// ---------- Settings ----------
function syncSettingsUi() {
  const meta = getVaultMeta();
  const statusMap = {
    pin: "🔒 현재 상태: PIN 암호화 잠금 활성화됨 (이 기기에만 저장)",
    plain: "🔑 현재 상태: API 키 저장됨 (PIN 잠금 미사용)",
    demo: "💡 현재 상태: API 키 미등록 (SEO 프롬프트 수동 복사 / 데모 모드)",
    none: "미설정",
  };
  $("settings-vault-status").textContent = statusMap[meta.mode] || "";
  $("set-model").value = state.prefs.model;
  $("set-disclosure").value = state.prefs.disclosureText;
}

$("set-use-pin").addEventListener("change", (e) => {
  $("set-pin-wrap").classList.toggle("hidden", !e.target.checked);
});

$("btn-settings-save-key").addEventListener("click", async () => {
  const key = $("set-api-key").value.trim() || state.apiKey;
  const usePin = $("set-use-pin").checked;
  const pin = $("set-pin").value.trim();
  try {
    if (usePin) {
      await saveApiKeyWithPin(key, pin);
      state.mode = "pin";
      state.apiKey = key;
      showToast("PIN 암호화 저장이 완료되었습니다.");
    } else {
      saveApiKeyPlain(key);
      state.mode = "plain";
      state.apiKey = key;
      showToast("API 키를 기기에 저장했습니다.");
    }
    $("set-api-key").value = "";
    $("set-pin").value = "";
    updateHeaderStatus();
    syncSettingsUi();
  } catch (err) {
    showToast(err.message);
  }
});

$("btn-settings-test-key").addEventListener("click", async () => {
  const key = $("set-api-key").value.trim() || state.apiKey;
  if (!key) {
    showToast("먼저 Gemini API 키를 입력해 주세요.");
    return;
  }
  const btn = $("btn-settings-test-key");
  btn.disabled = true;
  btn.textContent = "테스트 중...";
  try {
    const targetModel = $("set-model").value.trim() || state.prefs.model || "gemini-helium";
    await testGeminiApiKey(key, targetModel);
    showToast(`✅ Gemini 연결 성공! (${targetModel})`);
  } catch (err) {
    showToast(`❌ 연결 실패: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "연결 테스트";
  }
});

document.querySelectorAll(".model-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    $("set-model").value = chip.dataset.model || "gemini-helium";
  });
});

$("btn-settings-demo").addEventListener("click", () => {
  saveDemoMode();
  state.mode = "demo";
  state.apiKey = "";
  updateHeaderStatus();
  syncSettingsUi();
  showToast("수동 프롬프트 / 데모 모드로 전환했습니다.");
});

$("btn-settings-clear").addEventListener("click", () => {
  if (!confirm("저장된 API 키와 PIN 잠금을 삭제할까요?")) return;
  clearVault();
  state.apiKey = "";
  state.mode = "demo";
  showGate();
});

$("btn-settings-save-prefs").addEventListener("click", () => {
  const modelVal = $("set-model").value.trim().replace(/^models\//, "") || "gemini-helium";
  $("set-model").value = modelVal;
  state.prefs = savePrefs({
    model: modelVal,
    disclosureText: $("set-disclosure").value.trim() || state.prefs.disclosureText,
  });
  updateHeaderStatus();
  showToast(`환경설정을 저장했습니다. (모델: ${modelVal})`);
});

// ---------- Navigation (Mobile bottom + PC top) ----------
document.querySelectorAll(".nav-btn, .pc-nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.nav));
});

// ---------- PWA install prompt & Service Worker ----------
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  $("btn-install-pwa").classList.remove("hidden");
});

$("btn-install-pwa").addEventListener("click", async () => {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  await state.deferredInstallPrompt.userChoice;
  state.deferredInstallPrompt = null;
  $("btn-install-pwa").classList.add("hidden");
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // 로컬 file:// 등 비지원 환경에서는 무시
    });
  });
}

// Start
showGate();
