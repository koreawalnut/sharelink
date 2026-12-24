(() => {
  const state = {
    selectedFiles: [],
    currentPost: null,
  };

  const els = {
    viewCreate: document.getElementById("view-create"),
    viewStudio: document.getElementById("view-studio"),
    btnNewPost: document.getElementById("btn-new-post"),
    historyList: document.getElementById("history-list"),
    historyCount: document.getElementById("history-count"),

    form: document.getElementById("generate-form"),
    dropzone: document.getElementById("dropzone"),
    imageInput: document.getElementById("image-input"),
    previewGrid: document.getElementById("image-preview-grid"),
    btnGenerate: document.getElementById("btn-generate"),
    userMemo: document.getElementById("user_memo"),
    btnPreparePrompt: document.getElementById("btn-prepare-prompt"),
    preparedPromptOutput: document.getElementById("prepared-prompt-output"),
    btnPasteAiResult: document.getElementById("btn-paste-ai-result"),
    rawAiResponse: document.getElementById("raw-ai-response"),
    btnImportResult: document.getElementById("btn-import-result"),

    btnCopySmarteditor: document.getElementById("btn-copy-smarteditor"),
    btnCopyTitle: document.getElementById("btn-copy-title"),
    btnDownloadZip: document.getElementById("btn-download-zip"),
    btnSaveEdits: document.getElementById("btn-save-edits"),
    btnSaveStatus: document.getElementById("btn-save-status"),
    chkPhotoGuides: document.getElementById("chk-photo-guides"),

    editTitle: document.getElementById("edit-title"),
    titleCharCount: document.getElementById("title-char-count"),
    titleCandidates: document.getElementById("title-candidates"),
    previewArticle: document.getElementById("preview-article"),
    previewProviderTag: document.getElementById("preview-provider-tag"),

    editDisclosure: document.getElementById("edit-disclosure"),
    editSharelink: document.getElementById("edit-sharelink"),
    editQuote: document.getElementById("edit-quote"),
    editIntro: document.getElementById("edit-intro"),
    editPhotoSections: document.getElementById("edit-photo-sections"),
    editPros: document.getElementById("edit-pros"),
    editCons: document.getElementById("edit-cons"),
    editRecommended: document.getElementById("edit-recommended"),
    editFaqs: document.getElementById("edit-faqs"),
    editClosing: document.getElementById("edit-closing"),
    editCta: document.getElementById("edit-cta"),
    editTags: document.getElementById("edit-tags"),
    editThreads: document.getElementById("edit-threads"),

    outTagsComma: document.getElementById("out-tags-comma"),
    outHashtags: document.getElementById("out-hashtags"),
    outPlainText: document.getElementById("out-plain-text"),

    complianceScore: document.getElementById("compliance-score"),
    complianceStats: document.getElementById("compliance-stats"),
    complianceList: document.getElementById("compliance-list"),
    needsCheckCard: document.getElementById("needs-check-card"),
    needsCheckList: document.getElementById("needs-check-list"),

    editStatus: document.getElementById("edit-status"),
    editPublishedUrl: document.getElementById("edit-published-url"),
    editSubTag: document.getElementById("edit-sub-tag"),

    toast: document.getElementById("toast"),
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2800);
  }

  function escapeHtml(text) {
    return (text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showCreateView() {
    state.currentPost = null;
    els.viewStudio.classList.add("hidden");
    els.viewCreate.classList.remove("hidden");
    highlightActiveHistory();
  }

  function showStudioView() {
    els.viewCreate.classList.add("hidden");
    els.viewStudio.classList.remove("hidden");
  }

  // ---------- Image upload & reorder ----------
  function addFiles(fileList) {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    for (const file of fileList) {
      if (!allowed.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        showToast(`지원하지 않는 파일 형식입니다: ${file.name}`);
        continue;
      }
      if (state.selectedFiles.length >= 10) {
        showToast("사진은 최대 10장까지 업로드할 수 있습니다.");
        break;
      }
      state.selectedFiles.push(file);
    }
    renderSelectedFiles();
  }

  function renderSelectedFiles() {
    els.previewGrid.innerHTML = "";
    state.selectedFiles.forEach((file, idx) => {
      const tile = document.createElement("div");
      tile.className = "img-tile";
      const objUrl = URL.createObjectURL(file);

      tile.innerHTML = `
        <img src="${objUrl}" alt="${escapeHtml(file.name)}" />
        <div class="img-tile-bar">
          <span>사진 ${idx + 1}</span>
          <div class="img-tile-actions">
            <button type="button" data-move="-1" title="앞으로">←</button>
            <button type="button" data-move="1" title="뒤로">→</button>
            <button type="button" data-remove="1" title="삭제">✕</button>
          </div>
        </div>
      `;

      tile.querySelector("img").onload = () => URL.revokeObjectURL(objUrl);
      tile.querySelector('[data-move="-1"]').addEventListener("click", () => moveFile(idx, -1));
      tile.querySelector('[data-move="1"]').addEventListener("click", () => moveFile(idx, 1));
      tile.querySelector('[data-remove="1"]').addEventListener("click", () => {
        state.selectedFiles.splice(idx, 1);
        renderSelectedFiles();
      });

      els.previewGrid.appendChild(tile);
    });
  }

  function moveFile(idx, delta) {
    const next = idx + delta;
    if (next < 0 || next >= state.selectedFiles.length) return;
    const tmp = state.selectedFiles[idx];
    state.selectedFiles[idx] = state.selectedFiles[next];
    state.selectedFiles[next] = tmp;
    renderSelectedFiles();
  }

  els.dropzone.addEventListener("click", () => els.imageInput.click());
  els.imageInput.addEventListener("change", (e) => {
    addFiles(e.target.files);
    els.imageInput.value = "";
  });
  els.dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.dropzone.classList.add("dragover");
  });
  els.dropzone.addEventListener("dragleave", () => els.dropzone.classList.remove("dragover"));
  els.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropzone.classList.remove("dragover");
    addFiles(e.dataTransfer.files);
  });

  document.querySelectorAll(".chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const snippet = btn.dataset.snippet || "";
      const cur = els.userMemo.value.trim();
      els.userMemo.value = cur ? `${cur}\n- ${snippet}` : `- ${snippet}`;
      els.userMemo.focus();
    });
  });

  // ---------- History sidebar ----------
  async function loadHistory() {
    const res = await fetch("/api/posts");
    if (!res.ok) return;
    const items = await res.json();
    els.historyCount.textContent = String(items.length);

    if (!items.length) {
      els.historyList.innerHTML = `<div class="empty-hint">아직 생성된 글이 없습니다.</div>`;
      return;
    }

    els.historyList.innerHTML = "";
    items.forEach((item) => {
      const el = document.createElement("div");
      el.className = "history-item";
      el.dataset.id = item.id;
      const statusLabel = item.status === "published" ? "발행완료" : "초안";
      const statusCls = item.status === "published" ? "status-published" : "status-draft";

      el.innerHTML = `
        <img class="history-thumb" src="${escapeHtml(item.thumbnail_url)}" alt="" />
        <div class="history-meta">
          <div class="history-title" title="${escapeHtml(item.selected_title)}">${escapeHtml(item.selected_title)}</div>
          <div class="history-sub">
            <span class="status-dot ${statusCls}">${statusLabel}</span>
            <span>사진 ${item.image_count}장</span>
            <span>${escapeHtml(item.ai_provider)}</span>
          </div>
        </div>
        <button class="btn-icon-del" title="삭제">✕</button>
      `;

      el.addEventListener("click", (e) => {
        if (e.target.closest(".btn-icon-del")) return;
        openPost(item.id);
      });

      el.querySelector(".btn-icon-del").addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!confirm(`"${item.selected_title}" 초안을 삭제할까요?`)) return;
        const delRes = await fetch(`/api/posts/${item.id}`, { method: "DELETE" });
        if (delRes.ok) {
          showToast("초안을 삭제했습니다.");
          if (state.currentPost && state.currentPost.id === item.id) {
            showCreateView();
          }
          await loadHistory();
        }
      });

      els.historyList.appendChild(el);
    });

    highlightActiveHistory();
  }

  function highlightActiveHistory() {
    const activeId = state.currentPost ? state.currentPost.id : null;
    document.querySelectorAll(".history-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.id === activeId);
    });
  }

  async function openPost(postId) {
    const res = await fetch(`/api/posts/${postId}`);
    if (!res.ok) {
      showToast("포스팅을 불러오지 못했습니다.");
      return;
    }
    const post = await res.json();
    renderStudio(post);
  }

  // ---------- Generation mode tabs (Manual SEO Prompt vs API) ----------
  document.querySelectorAll(".mode-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      const mode = tabBtn.dataset.genMode;
      document.querySelectorAll(".mode-tab").forEach((b) => b.classList.toggle("active", b === tabBtn));
      document.querySelectorAll(".mode-panel").forEach((p) => {
        p.classList.toggle("active", p.id === `panel-gen-${mode}`);
      });
    });
  });

  if (els.btnPreparePrompt) {
    els.btnPreparePrompt.addEventListener("click", async () => {
      const productName = document.getElementById("product_name").value.trim();
      if (!productName) {
        showToast("먼저 상품명을 입력해 주세요.");
        document.getElementById("product_name").focus();
        return;
      }

      const fd = new FormData();
      fd.append("product_name", productName);
      fd.append("category", document.getElementById("category").value);
      fd.append("price_text", document.getElementById("price_text").value);
      fd.append("tone", document.getElementById("tone").value);
      fd.append("user_memo", els.userMemo.value);
      fd.append("main_keyword", document.getElementById("main_keyword").value);
      fd.append("sub_keywords", document.getElementById("sub_keywords").value);
      fd.append("search_intent", document.getElementById("search_intent").value);
      fd.append(
        "image_names",
        state.selectedFiles.map((f) => f.name).join("\n")
      );
      fd.append("image_count", String(Math.max(1, state.selectedFiles.length || 3)));

      els.btnPreparePrompt.disabled = true;
      try {
        const res = await fetch("/api/posts/prepare-prompt", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.detail || "프롬프트 생성에 실패했습니다.");
          return;
        }
        els.preparedPromptOutput.value = data.prompt_text;
        try {
          await navigator.clipboard.writeText(data.prompt_text);
          showToast("SEO 프롬프트가 생성되어 클립보드에 복사되었습니다! 웹 AI에 사진과 함께 붙여넣으세요.");
        } catch {
          showToast("SEO 프롬프트가 생성되었습니다. 아래 텍스트를 복사해 사용해 주세요.");
        }
      } catch (err) {
        showToast(`오류: ${err.message}`);
      } finally {
        els.btnPreparePrompt.disabled = false;
      }
    });
  }

  if (els.btnPasteAiResult) {
    els.btnPasteAiResult.addEventListener("click", async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          els.rawAiResponse.value = text;
          showToast("클립보드 내용을 붙여넣었습니다.");
        }
      } catch {
        showToast("입력창을 클릭해 Ctrl+V로 직접 붙여넣어 주세요.");
      }
    });
  }

  if (els.btnImportResult) {
    els.btnImportResult.addEventListener("click", async () => {
      if (!state.selectedFiles.length) {
        showToast("상품 사진을 최소 1장 이상 추가해 주세요.");
        return;
      }
      const productName = document.getElementById("product_name").value.trim();
      const sharelinkUrl = document.getElementById("sharelink_url").value.trim();
      const rawAi = els.rawAiResponse.value.trim();
      if (!productName || !sharelinkUrl) {
        showToast("상품명과 토스 쉐어링크 URL을 입력해 주세요.");
        return;
      }
      if (!rawAi) {
        showToast("웹 AI가 생성한 JSON 응답을 2단계 입력창에 붙여넣어 주세요.");
        els.rawAiResponse.focus();
        return;
      }

      const fd = new FormData(els.form);
      fd.append("raw_ai_response", rawAi);
      state.selectedFiles.forEach((f) => fd.append("images", f, f.name));

      els.btnImportResult.disabled = true;
      const orig = els.btnImportResult.textContent;
      els.btnImportResult.textContent = "⏳ JSON 파싱 및 이미지 최적화 중...";

      try {
        const res = await fetch("/api/posts/import-result", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.detail || "AI 결과 적용에 실패했습니다.");
          return;
        }
        state.selectedFiles = [];
        renderSelectedFiles();
        els.form.reset();
        els.preparedPromptOutput.value = "";
        els.rawAiResponse.value = "";
        showToast("외부 AI 결과가 적용되었습니다! SEO·약관 점수를 확인해 보세요.");
        renderStudio(data);
        await loadHistory();
      } catch (err) {
        showToast(`네트워크 오류: ${err.message}`);
      } finally {
        els.btnImportResult.disabled = false;
        els.btnImportResult.textContent = orig;
      }
    });
  }

  // ---------- Generate post ----------
  els.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.selectedFiles.length) {
      showToast("상품 사진을 최소 1장 이상 추가해 주세요.");
      return;
    }

    const fd = new FormData(els.form);
    state.selectedFiles.forEach((f) => fd.append("images", f, f.name));

    els.btnGenerate.disabled = true;
    const origText = els.btnGenerate.textContent;
    els.btnGenerate.textContent = "⏳ 사진 분석 및 네이버 리뷰 생성 중...";

    try {
      const res = await fetch("/api/posts/generate", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.detail || "생성에 실패했습니다.");
        return;
      }

      state.selectedFiles = [];
      renderSelectedFiles();
      els.form.reset();
      showToast("네이버 블로그 초안이 생성되었습니다!");
      renderStudio(data);
      await loadHistory();
    } catch (err) {
      showToast(`네트워크 오류: ${err.message}`);
    } finally {
      els.btnGenerate.disabled = false;
      els.btnGenerate.textContent = origText;
    }
  });

  // ---------- Studio rendering ----------
  function renderStudio(post) {
    state.currentPost = post;
    showStudioView();
    highlightActiveHistory();

    els.btnDownloadZip.href = `/api/posts/${post.id}/images.zip`;
    els.previewProviderTag.textContent = `생성 엔진: ${post.ai_provider}`;

    // Title & candidates
    els.editTitle.value = post.selected_title || "";
    updateTitleCount();
    els.titleCandidates.innerHTML = "";
    (post.content.title_candidates || []).forEach((cand, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "candidate-btn";
      btn.textContent = `후보 ${idx + 1}: ${cand}`;
      btn.addEventListener("click", () => {
        els.editTitle.value = cand;
        updateTitleCount();
      });
      els.titleCandidates.appendChild(btn);
    });

    // Preview & outputs
    els.previewArticle.innerHTML = post.rendered.preview_html;
    els.outTagsComma.value = post.rendered.tags_comma;
    els.outHashtags.value = post.rendered.hashtags_space;
    els.outPlainText.value = post.rendered.plain_text;

    // Structured editor fields
    els.editDisclosure.value = post.disclosure_text || "";
    els.editSharelink.value = post.sharelink_url || "";
    els.editQuote.value = post.content.summary_quote || "";
    els.editIntro.value = (post.content.intro_paragraphs || []).join("\n");
    els.editPros.value = (post.content.pros || []).join("\n");
    els.editCons.value = (post.content.cons || []).join("\n");
    els.editRecommended.value = (post.content.recommended_for || []).join("\n");
    els.editClosing.value = (post.content.closing_paragraphs || []).join("\n");
    els.editCta.value = post.content.cta_label || "";
    els.editTags.value = (post.content.tags || []).join(", ");
    els.editThreads.value = post.content.threads_post || "";

    // Photo sections editor
    const imgMap = new Map(post.images.map((i) => [i.index, i]));
    els.editPhotoSections.innerHTML = "";
    (post.content.photo_sections || []).forEach((sec) => {
      const img = imgMap.get(sec.image_index);
      const card = document.createElement("div");
      card.className = "photo-sec-card";
      card.dataset.imageIndex = String(sec.image_index);
      card.innerHTML = `
        <div class="photo-sec-head">
          ${img ? `<img src="${escapeHtml(img.url)}" alt="" />` : ""}
          <div>
            <strong>사진 ${sec.image_index} 섹션</strong>
            <div class="muted">${img ? `${escapeHtml(img.filename)} (${img.width}×${img.height})` : ""}</div>
          </div>
        </div>
        <div class="editor-stack">
          <div class="form-group">
            <label>소제목</label>
            <input type="text" class="sec-subheading" value="${escapeHtml(sec.subheading)}" />
          </div>
          <div class="two-col">
            <div class="form-group">
              <label>사진 캡션</label>
              <input type="text" class="sec-caption" value="${escapeHtml(sec.caption)}" />
            </div>
            <div class="form-group">
              <label>대체 텍스트 (alt)</label>
              <input type="text" class="sec-alt" value="${escapeHtml(sec.alt_text)}" />
            </div>
          </div>
          <div class="form-group">
            <label>본문 문단 (줄바꿈 구분)</label>
            <textarea rows="3" class="sec-body">${escapeHtml((sec.body_paragraphs || []).join("\n"))}</textarea>
          </div>
        </div>
      `;
      els.editPhotoSections.appendChild(card);
    });

    // FAQs editor
    els.editFaqs.innerHTML = "";
    (post.content.faqs || []).forEach((faq, idx) => {
      const card = document.createElement("div");
      card.className = "faq-card";
      card.innerHTML = `
        <div class="editor-stack">
          <div class="form-group">
            <label>FAQ ${idx + 1} 질문</label>
            <input type="text" class="faq-q" value="${escapeHtml(faq.question)}" />
          </div>
          <div class="form-group">
            <label>FAQ ${idx + 1} 답변</label>
            <textarea rows="2" class="faq-a">${escapeHtml(faq.answer)}</textarea>
          </div>
        </div>
      `;
      els.editFaqs.appendChild(card);
    });

    // Status panel
    els.editStatus.value = post.status || "draft";
    els.editPublishedUrl.value = post.published_url || "";
    els.editSubTag.value = post.sub_tag || "";

    // Compliance panel
    const rep = post.compliance;
    els.complianceScore.textContent = `${rep.score}점`;
    els.complianceScore.className = `score-pill ${!rep.ready_to_publish ? "error" : rep.score < 85 ? "warn" : ""}`;
    const readMin = Math.max(1, Math.round(rep.estimated_read_seconds / 60));
    els.complianceStats.textContent = `공백 제외 ${rep.char_count}자 · 예상 읽기 약 ${readMin}분`;

    els.complianceList.innerHTML = "";
    rep.checks.forEach((chk) => {
      const icon = chk.level === "ok" ? "✅" : chk.level === "warn" ? "⚠️" : "❌";
      const li = document.createElement("li");
      li.className = chk.level;
      li.innerHTML = `<strong>${icon} ${escapeHtml(chk.label)}</strong><span>${escapeHtml(chk.message)}</span>`;
      els.complianceList.appendChild(li);
    });

    const notes = post.content.needs_user_check || [];
    if (notes.length) {
      els.needsCheckCard.classList.remove("hidden");
      els.needsCheckList.innerHTML = notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("");
    } else {
      els.needsCheckCard.classList.add("hidden");
    }
  }

  function updateTitleCount() {
    els.titleCharCount.textContent = `${els.editTitle.value.trim().length}자 (권장 12~42자)`;
  }

  els.editTitle.addEventListener("input", updateTitleCount);

  function splitLines(val) {
    return (val || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function collectEditsPayload() {
    const post = state.currentPost;
    const photoSections = Array.from(els.editPhotoSections.querySelectorAll(".photo-sec-card")).map(
      (card) => ({
        image_index: Number(card.dataset.imageIndex),
        subheading: card.querySelector(".sec-subheading").value.trim(),
        caption: card.querySelector(".sec-caption").value.trim(),
        alt_text: card.querySelector(".sec-alt").value.trim(),
        body_paragraphs: splitLines(card.querySelector(".sec-body").value),
      })
    );

    const faqs = Array.from(els.editFaqs.querySelectorAll(".faq-card"))
      .map((card) => ({
        question: card.querySelector(".faq-q").value.trim(),
        answer: card.querySelector(".faq-a").value.trim(),
      }))
      .filter((f) => f.question || f.answer);

    const tags = els.editTags.value
      .split(",")
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean);

    const updatedContent = {
      ...post.content,
      selected_title: els.editTitle.value.trim(),
      summary_quote: els.editQuote.value.trim(),
      intro_paragraphs: splitLines(els.editIntro.value),
      photo_sections: photoSections,
      pros: splitLines(els.editPros.value),
      cons: splitLines(els.editCons.value),
      recommended_for: splitLines(els.editRecommended.value),
      faqs,
      closing_paragraphs: splitLines(els.editClosing.value),
      cta_label: els.editCta.value.trim(),
      tags,
      threads_post: els.editThreads.value.trim(),
    };

    return {
      selected_title: els.editTitle.value.trim(),
      sharelink_url: els.editSharelink.value.trim(),
      sub_tag: els.editSubTag.value.trim(),
      disclosure_text: els.editDisclosure.value.trim(),
      status: els.editStatus.value,
      published_url: els.editPublishedUrl.value.trim(),
      content: updatedContent,
    };
  }

  async function saveCurrentPost() {
    if (!state.currentPost) return;
    const payload = collectEditsPayload();
    const res = await fetch(`/api/posts/${state.currentPost.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.detail || "저장에 실패했습니다.");
      return;
    }
    renderStudio(data);
    await loadHistory();
    showToast("수정사항을 저장하고 품질 점검을 갱신했습니다.");
  }

  els.btnSaveEdits.addEventListener("click", saveCurrentPost);
  els.btnSaveStatus.addEventListener("click", saveCurrentPost);
  els.btnNewPost.addEventListener("click", showCreateView);

  // ---------- Clipboard copy (SmartEditor ONE Rich HTML) ----------
  async function copyRichHtml(htmlStr, plainStr) {
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        const item = new ClipboardItem({
          "text/html": new Blob([htmlStr], { type: "text/html" }),
          "text/plain": new Blob([plainStr], { type: "text/plain" }),
        });
        await navigator.clipboard.write([item]);
        return true;
      } catch (_err) {
        // Fallback below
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

  els.btnCopySmarteditor.addEventListener("click", async () => {
    if (!state.currentPost) return;
    const withGuides = els.chkPhotoGuides.checked;
    const htmlStr = withGuides
      ? state.currentPost.rendered.smarteditor_html
      : state.currentPost.rendered.smarteditor_html_no_placeholders;
    const ok = await copyRichHtml(htmlStr, state.currentPost.rendered.plain_text);
    showToast(
      ok
        ? "서식 복사 완료! 네이버 스마트에디터 ONE에 Ctrl+V로 붙여넣으세요."
        : "복사에 실패했습니다. 브라우저 클립보드 권한을 확인해 주세요."
    );
  });

  els.btnCopyTitle.addEventListener("click", async () => {
    const title = els.editTitle.value.trim();
    if (!title) return;
    await navigator.clipboard.writeText(title);
    showToast("제목을 복사했습니다.");
  });

  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      await navigator.clipboard.writeText(target.value);
      showToast("클립보드에 복사했습니다.");
    });
  });

  // Tabs
  document.querySelectorAll(".tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      const name = tabBtn.dataset.tab;
      document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === tabBtn));
      document.querySelectorAll(".tab-panel").forEach((p) => {
        p.classList.toggle("active", p.id === `tab-${name}`);
      });
    });
  });

  // Initial load
  loadHistory();
})();
