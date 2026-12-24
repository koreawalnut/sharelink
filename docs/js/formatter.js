/**
 * 모바일 네이버 블로그 앱(STEP별 텍스트) + PC 네이버 스마트에디터 ONE(Rich HTML) 포매터 & SEO/약관 검증기
 */

const TOSS_HOSTS = ["toss.im", "toss.me", "toss.shopping", "tosspayments.com"];
const PLACEHOLDER_RE = /\[직접\s*(확인|입력|경험)[^\]]*\]/g;

function escHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function validateSharelinkUrl(url) {
  const cleaned = (url || "").trim();
  if (!cleaned) {
    return { valid: false, isToss: false, message: "쉐어링크 URL이 비어 있습니다." };
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false, isToss: false, message: "https:// 형식의 링크를 입력해 주세요." };
    }
    const host = parsed.hostname.toLowerCase();
    const isToss = TOSS_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    if (!isToss) {
      return {
        valid: true,
        isToss: false,
        message: `토스 도메인(toss.im 등)이 아닙니다 (${host}). 공개용 쉐어링크인지 확인하세요.`,
      };
    }
    return { valid: true, isToss: true, message: "유효한 토스 쉐어링크 도메인입니다." };
  } catch {
    return { valid: false, isToss: false, message: "올바른 URL 형식이 아닙니다." };
  }
}

export function sanitizeSubTag(raw) {
  const cleaned = (raw || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  if (cleaned) return cleaned.slice(0, 64);
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(
    d.getDate()
  ).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(
    2,
    "0"
  )}`;
  return `naver_${stamp}`;
}

export function buildMobileCopyBlocks(post) {
  const c = post.content;
  const photos = post.photos || [];
  const photoMap = new Map(photos.map((p) => [p.index, p]));
  const disc = (post.disclosureText || "").trim();

  const introLines = [];
  if (disc) introLines.push(disc, "");
  if ((c.summary_quote || "").trim()) introLines.push(`“${c.summary_quote.trim()}”`, "");
  (c.intro_paragraphs || []).filter(Boolean).forEach((p) => introLines.push(p.trim(), ""));
  const introText = (post.customIntroText || "").trim() || introLines.join("\n").trim();

  const photoBlocks = (c.photo_sections || []).map((sec) => {
    const p = photoMap.get(sec.image_index);
    const lines = [];
    if ((sec.subheading || "").trim()) lines.push(`■ ${sec.subheading.trim()}`, "");
    if ((sec.caption || "").trim()) lines.push(`(${sec.caption.trim()})`, "");
    (sec.body_paragraphs || []).filter(Boolean).forEach((para) => lines.push(para.trim(), ""));
    return {
      imageIndex: sec.image_index,
      thumbDataUrl: p?.thumbDataUrl || "",
      name: p?.name || `사진 ${sec.image_index}`,
      subheading: sec.subheading || "",
      caption: sec.caption || "",
      altText: sec.alt_text || "",
      copyText: lines.join("\n").trim(),
    };
  });

  const summaryLines = ["■ 장점과 아쉬운 점 솔직 정리", ""];
  if ((c.pros || []).length) {
    summaryLines.push("👍 좋았던 점");
    c.pros.filter(Boolean).forEach((x) => summaryLines.push(`• ${x.trim()}`));
    summaryLines.push("");
  }
  if ((c.cons || []).length) {
    summaryLines.push("🤔 구매 전 고려할 점");
    c.cons.filter(Boolean).forEach((x) => summaryLines.push(`• ${x.trim()}`));
    summaryLines.push("");
  }
  if ((c.recommended_for || []).length) {
    summaryLines.push("■ 이런 분께 추천해요");
    c.recommended_for.filter(Boolean).forEach((x) => summaryLines.push(`• ${x.trim()}`));
    summaryLines.push("");
  }
  if ((c.faqs || []).length) {
    summaryLines.push("■ 구매 전 체크포인트 (FAQ)");
    c.faqs.forEach((faq) => {
      if (faq.question || faq.answer) {
        summaryLines.push(`Q. ${faq.question.trim()}`);
        summaryLines.push(`A. ${faq.answer.trim()}`, "");
      }
    });
  }
  (c.closing_paragraphs || []).filter(Boolean).forEach((p) => summaryLines.push(p.trim(), ""));
  const summaryText = (post.customSummaryText || "").trim() || summaryLines.join("\n").trim();

  const cta = (c.cta_label || "").trim() || "👉 토스쇼핑에서 상품 상세 보기";
  const linkLines = [cta, post.sharelinkUrl || ""];
  if (disc) linkLines.push("", `※ ${disc}`);
  const linkBlockText = linkLines.join("\n").trim();

  const cleanTags = (c.tags || []).map((t) => String(t).replace(/^#/, "").trim()).filter(Boolean);
  const tagsComma = cleanTags.join(", ");
  const hashtagsSpace = cleanTags.map((t) => `#${t.replace(/\s+/g, "")}`).join(" ");

  const fullParts = [introText, ""];
  photoBlocks.forEach((pb) => {
    fullParts.push(`[📷 여기에 사진 ${pb.imageIndex} 삽입]`, pb.copyText, "");
  });
  fullParts.push("──────────", "", summaryText, "", linkBlockText);
  if (hashtagsSpace) fullParts.push("", hashtagsSpace);
  const fullMobileText = fullParts.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  return {
    title: post.selectedTitle || c.selected_title || "",
    introText,
    photoBlocks,
    summaryText,
    linkUrlOnly: (post.sharelinkUrl || "").trim(),
    linkBlockText,
    tagsComma,
    hashtagsSpace,
    threadsPost: (c.threads_post || "").trim(),
    fullMobileText,
  };
}

/**
 * PC 네이버 스마트에디터 ONE 붙여넣기용 Rich HTML 및 미리보기 HTML 생성
 */
export function buildPcHtml(post, { mode = "smarteditor_with_guides" } = {}) {
  const c = post.content;
  const blocks = buildMobileCopyBlocks(post);
  const photos = post.photos || [];
  const photoMap = new Map(photos.map((p) => [p.index, p]));
  const disc = (post.disclosureText || "").trim();
  const urlValid = validateSharelinkUrl(post.sharelinkUrl).valid;
  const safeHref = urlValid ? escHtml((post.sharelinkUrl || "").trim()) : "#";
  const parts = [];

  if (mode === "preview") {
    parts.push(
      `<h1 style="font-size:23px;line-height:1.4;margin:0 0 14px;color:#111827;">${escHtml(
        blocks.title
      )}</h1>`
    );
  }

  if (disc) {
    parts.push(
      `<p style="font-size:13px;color:#6b7280;background:#f8fafc;border:1px solid #e5e7eb;padding:10px 14px;border-radius:8px;margin:0 0 18px;line-height:1.6;">${escHtml(
        disc
      )}</p>`
    );
  }

  if ((post.customIntroText || "").trim()) {
    post.customIntroText
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter((s) => s && s !== disc)
      .forEach((p) => {
        if (p.startsWith("“") && p.endsWith("”")) {
          parts.push(
            `<blockquote style="border-left:4px solid #03c75a;margin:0 0 20px;padding:10px 16px;background:#f3fbf6;color:#1f2937;font-weight:600;line-height:1.7;">${escHtml(
              p.slice(1, -1)
            )}</blockquote>`
          );
        } else {
          parts.push(
            `<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">${escHtml(p)}</p>`
          );
        }
      });
  } else {
    if ((c.summary_quote || "").trim()) {
      parts.push(
        `<blockquote style="border-left:4px solid #03c75a;margin:0 0 20px;padding:10px 16px;background:#f3fbf6;color:#1f2937;font-weight:600;line-height:1.7;">${escHtml(
          c.summary_quote
        )}</blockquote>`
      );
    }
    (c.intro_paragraphs || []).filter(Boolean).forEach((p) => {
      parts.push(
        `<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">${escHtml(p)}</p>`
      );
    });
  }

  parts.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0;" />');

  for (const sec of c.photo_sections || []) {
    const p = photoMap.get(sec.image_index);
    parts.push(
      `<h2 style="font-size:19px;line-height:1.45;margin:22px 0 12px;color:#111827;">${escHtml(
        sec.subheading
      )}</h2>`
    );
    if (mode === "preview" && p?.thumbDataUrl) {
      parts.push(
        `<figure style="margin:12px 0 16px;text-align:center;"><img src="${p.thumbDataUrl}" alt="${escHtml(
          sec.alt_text
        )}" style="max-width:100%;border-radius:10px;border:1px solid #e5e7eb;" /><figcaption style="font-size:13px;color:#6b7280;margin-top:6px;">[사진 ${
          sec.image_index
        }] ${escHtml(sec.caption)}</figcaption></figure>`
      );
    } else if (mode === "smarteditor_with_guides") {
      parts.push(
        `<p style="margin:12px 0 14px;padding:10px 12px;background:#fffbeb;border:1px dashed #f59e0b;color:#92400e;font-size:14px;line-height:1.6;"><strong>📷 [여기에 사진 ${
          sec.image_index
        } 삽입: ${escHtml(p?.name || `사진_${sec.image_index}.jpg`)}]</strong><br/>추천 캡션: ${escHtml(
          sec.caption
        )}</p>`
      );
    }
    (sec.body_paragraphs || []).filter(Boolean).forEach((para) => {
      parts.push(
        `<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">${escHtml(para)}</p>`
      );
    });
  }

  parts.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0;" />');

  if ((post.customSummaryText || "").trim()) {
    post.customSummaryText
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((blk) => {
        if (blk.startsWith("■ ")) {
          parts.push(
            `<h2 style="font-size:19px;line-height:1.45;margin:20px 0 10px;color:#111827;">${escHtml(
              blk.slice(2)
            )}</h2>`
          );
        } else {
          parts.push(
            `<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;white-space:pre-line;">${escHtml(
              blk
            )}</p>`
          );
        }
      });
  } else {
    parts.push(
      '<h2 style="font-size:19px;line-height:1.45;margin:20px 0 12px;color:#111827;">장점과 아쉬운 점 솔직 정리</h2>'
    );
    if ((c.pros || []).length) {
      parts.push('<p style="margin:0 0 8px;font-weight:700;color:#059669;">👍 좋았던 점</p>');
      parts.push(
        `<ul style="margin:0 0 16px;padding-left:20px;line-height:1.8;color:#222;">${c.pros
          .filter(Boolean)
          .map((x) => `<li>${escHtml(x)}</li>`)
          .join("")}</ul>`
      );
    }
    if ((c.cons || []).length) {
      parts.push('<p style="margin:0 0 8px;font-weight:700;color:#d97706;">🤔 구매 전 고려할 점</p>');
      parts.push(
        `<ul style="margin:0 0 16px;padding-left:20px;line-height:1.8;color:#222;">${c.cons
          .filter(Boolean)
          .map((x) => `<li>${escHtml(x)}</li>`)
          .join("")}</ul>`
      );
    }
    if ((c.recommended_for || []).length) {
      parts.push(
        '<h3 style="font-size:17px;line-height:1.45;margin:18px 0 10px;color:#111827;">이런 분께 추천해요</h3>'
      );
      parts.push(
        `<ul style="margin:0 0 16px;padding-left:20px;line-height:1.8;color:#222;">${c.recommended_for
          .filter(Boolean)
          .map((x) => `<li>${escHtml(x)}</li>`)
          .join("")}</ul>`
      );
    }
    if ((c.faqs || []).length) {
      parts.push(
        '<h3 style="font-size:17px;line-height:1.45;margin:18px 0 10px;color:#111827;">구매 전 체크포인트 (FAQ)</h3>'
      );
      c.faqs.forEach((f) => {
        parts.push(
          `<p style="margin:0 0 4px;font-weight:700;color:#111827;line-height:1.7;">Q. ${escHtml(
            f.question
          )}</p><p style="margin:0 0 14px;color:#374151;line-height:1.8;">A. ${escHtml(
            f.answer
          )}</p>`
        );
      });
    }
    parts.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0;" />');
    (c.closing_paragraphs || []).filter(Boolean).forEach((p) => {
      parts.push(
        `<p style="margin:0 0 14px;line-height:1.85;font-size:16px;color:#222;">${escHtml(p)}</p>`
      );
    });
  }

  const cta = (c.cta_label || "").trim() || "👉 토스쇼핑에서 상품 상세 보기";
  parts.push(
    `<p style="margin:18px 0 12px;padding:14px 16px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;text-align:center;line-height:1.7;"><a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:700;font-size:16px;text-decoration:underline;">${escHtml(
      cta
    )}</a><br/><span style="font-size:12px;color:#64748b;word-break:break-all;">${escHtml(
      post.sharelinkUrl || ""
    )}</span></p>`
  );

  if (disc) {
    parts.push(
      `<p style="margin:14px 0 0;font-size:12px;color:#6b7280;line-height:1.6;">※ ${escHtml(disc)}</p>`
    );
  }

  return parts.join("\n");
}

export function evaluateCompliance(post) {
  const c = post.content;
  const checks = [];

  const disc = (post.disclosureText || "").trim();
  const hasDisc = Boolean(disc) && /(수수료|대가|제휴|쉐어링크)/.test(disc);
  checks.push({
    key: "disclosure",
    label: "대가성 문구 명시 (필수)",
    passed: hasDisc,
    level: hasDisc ? "ok" : "error",
    message: hasDisc
      ? "경제적 이해관계 문구가 상·하단에 포함됩니다."
      : "토스 쉐어링크 대가성 문구(수수료/쉐어링크 등)가 누락되었습니다.",
  });

  const urlCheck = validateSharelinkUrl(post.sharelinkUrl);
  checks.push({
    key: "sharelink_url",
    label: "쉐어링크 URL 유효성",
    passed: urlCheck.valid && urlCheck.isToss,
    level: urlCheck.valid && urlCheck.isToss ? "ok" : urlCheck.valid ? "warn" : "error",
    message: urlCheck.message,
  });

  const imgCount = (post.photos || []).length;
  checks.push({
    key: "image_count",
    label: `직접 촬영 사진 (${imgCount}장)`,
    passed: imgCount >= 3,
    level: imgCount >= 3 ? "ok" : "warn",
    message:
      imgCount >= 3
        ? `총 ${imgCount}장 구성 (네이버 실물 리뷰 권장 3장 이상 충족)`
        : `현재 ${imgCount}장입니다. 네이버 블로그 노출을 위해 3~5장을 권장합니다.`,
  });

  const titleText = (post.selectedTitle || "").trim();
  const titleLen = titleText.length;
  const titleOk = titleLen >= 12 && titleLen <= 42;
  checks.push({
    key: "title_length",
    label: `검색 제목 길이 (${titleLen}자)`,
    passed: titleOk,
    level: titleOk ? "ok" : "warn",
    message: titleOk
      ? "모바일 네이버 검색에서 잘리지 않는 길이입니다."
      : "모바일 검색 최적화를 위해 12~42자 사이를 권장합니다.",
  });

  const blocks = buildMobileCopyBlocks(post);
  const fullBody = [
    blocks.introText,
    ...blocks.photoBlocks.map((pb) => pb.copyText),
    blocks.summaryText,
  ].join("\n");
  const charCount = fullBody.replace(/\s+/g, "").length;
  const lenOk = charCount >= 600 && charCount <= 2800;
  checks.push({
    key: "body_length",
    label: `본문 분량 (공백 제외 ${charCount}자)`,
    passed: lenOk,
    level: lenOk ? "ok" : "warn",
    message: lenOk
      ? "정보성 리뷰로 적정한 분량입니다."
      : "너무 짧으면 홍보글 저품질 위험이 있습니다. 600자 이상을 권장합니다.",
  });

  const balanced =
    (c.pros || []).filter(Boolean).length >= 2 && (c.cons || []).filter(Boolean).length >= 1;
  checks.push({
    key: "balanced",
    label: "장단점 균형 (신뢰도)",
    passed: balanced,
    level: balanced ? "ok" : "warn",
    message: balanced
      ? "장점과 구매 전 고려할 점이 균형 있게 포함되었습니다."
      : "아쉬운 점이나 유의사항을 1개 이상 넣으면 신뢰도가 높아집니다.",
  });

  const phMatches = fullBody.match(PLACEHOLDER_RE) || [];
  checks.push({
    key: "placeholders",
    label: "직접 보완 표시 정리",
    passed: phMatches.length === 0,
    level: phMatches.length === 0 ? "ok" : "warn",
    message:
      phMatches.length === 0
        ? "남아 있는 [직접 확인/보완] 문구가 없습니다."
        : `수정 전 [직접 확인/보완] 표시가 ${phMatches.length}곳 남아 있습니다.`,
  });

  const tagCount = (c.tags || []).filter(Boolean).length;
  const tagsOk = tagCount >= 6 && tagCount <= 15;
  checks.push({
    key: "tags",
    label: `네이버 태그 (${tagCount}개)`,
    passed: tagsOk,
    level: tagsOk ? "ok" : "warn",
    message: tagsOk ? "검색 유입에 적절한 태그 수입니다." : "태그는 6~15개 구성을 권장합니다.",
  });

  // SEO 키워드 점검
  const mainKw = (post.mainKeyword || "").trim();
  if (mainKw) {
    const kwLower = mainKw.toLowerCase();
    const idx = titleText.toLowerCase().indexOf(kwLower);
    const titleKwOk = idx >= 0 && idx <= 16;
    checks.push({
      key: "seo_title_keyword",
      label: `SEO 제목 키워드 ('${mainKw}')`,
      passed: titleKwOk,
      level: titleKwOk ? "ok" : "warn",
      message: titleKwOk
        ? `메인 키워드가 제목 앞쪽(${idx + 1}번째 글자)에 잘 배치되었습니다.`
        : idx > 16
        ? "메인 키워드가 제목 뒤쪽에 있습니다. 앞 15자 이내 배치를 권장합니다."
        : `제목에 메인 키워드('${mainKw}')가 빠져 있습니다.`,
    });

    const bodyLower = fullBody.toLowerCase();
    let kwCount = 0;
    let pos = 0;
    while ((pos = bodyLower.indexOf(kwLower, pos)) !== -1) {
      kwCount += 1;
      pos += kwLower.length;
    }
    const densityOk = kwCount >= 2 && kwCount <= 9;
    checks.push({
      key: "seo_body_density",
      label: `SEO 본문 키워드 밀도 (${kwCount}회)`,
      passed: densityOk,
      level: densityOk ? "ok" : "warn",
      message: densityOk
        ? `본문에 ${kwCount}회 자연 분산 배치되었습니다. (권장 3~8회)`
        : kwCount > 9
        ? `${kwCount}회로 과도하게 반복됩니다. 키워드 도배 저품질에 유의하세요.`
        : `${kwCount}회로 적습니다. 소제목·본문에 3~6회 자연스럽게 넣어 보세요.`,
    });
  }

  const subs = (post.subKeywords || []).map((s) => String(s || "").trim()).filter(Boolean);
  if (subs.length) {
    const searchable = `${titleText}\n${fullBody}\n${(c.tags || []).join(" ")}`.toLowerCase();
    const matched = subs.filter((s) => searchable.includes(s.toLowerCase()));
    const subOk = matched.length >= Math.max(1, Math.ceil(subs.length / 2));
    const missing = subs.filter((s) => !matched.includes(s));
    checks.push({
      key: "seo_sub_keywords",
      label: `SEO 서브 키워드 (${matched.length}/${subs.length})`,
      passed: subOk,
      level: subOk ? "ok" : "warn",
      message: subOk
        ? `서브 키워드(${matched.join(", ")})가 자연스럽게 반영되었습니다.`
        : `누락된 서브 키워드: ${missing.join(", ")}`,
    });
  }

  let score = 100;
  let hasError = false;
  for (const chk of checks) {
    if (chk.level === "error") {
      hasError = true;
      score -= 30;
    } else if (chk.level === "warn") {
      score -= 8;
    }
  }
  score = Math.max(0, Math.min(100, score));

  return {
    score,
    readyToPublish: !hasError,
    checks,
    charCount,
    estimatedReadMin: Math.max(1, Math.round(charCount / 420)),
  };
}
