/**
 * 모바일 네이버 블로그 앱용 복사 블록 포매터 & 토스 쉐어링크 약관·품질 검증기
 */

const TOSS_HOSTS = ["toss.im", "toss.me", "toss.shopping", "tosspayments.com"];
const PLACEHOLDER_RE = /\[직접\s*(확인|입력|경험)[^\]]*\]/g;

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
  return `mnaver_${stamp}`;
}

/**
 * 모바일 네이버 블로그 앱은 복잡한 HTML 붙여넣기 시 줄간격이 깨지기 쉬워
 * 깔끔한 텍스트 + 구간별 복사 카드 형태로 구성합니다.
 */
export function buildMobileCopyBlocks(post) {
  const c = post.content;
  const photos = post.photos || [];
  const photoMap = new Map(photos.map((p) => [p.index, p]));
  const disc = (post.disclosureText || "").trim();

  // 1) 도입부 블록 (상단 대가성 문구 + 요약 + 도입 문단)
  const introLines = [];
  if (disc) introLines.push(disc, "");
  if ((c.summary_quote || "").trim()) introLines.push(`“${c.summary_quote.trim()}”`, "");
  (c.intro_paragraphs || []).filter(Boolean).forEach((p) => introLines.push(p.trim(), ""));
  const introText = (post.customIntroText || "").trim() || introLines.join("\n").trim();

  // 2) 사진별 본문 블록 (갤러리 사진 1장 넣고 바로 아래 붙여넣기용)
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
      copyText: lines.join("\n").trim(),
    };
  });

  // 3) 장단점 · 추천 대상 · FAQ · 마무리 블록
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

  // 4) 쉐어링크 + 하단 대가성 문구 블록
  const cta = (c.cta_label || "").trim() || "👉 토스쇼핑에서 상품 상세 보기";
  const linkLines = [cta, post.sharelinkUrl || ""];
  if (disc) linkLines.push("", `※ ${disc}`);
  const linkBlockText = linkLines.join("\n").trim();

  // 5) 태그
  const cleanTags = (c.tags || []).map((t) => String(t).replace(/^#/, "").trim()).filter(Boolean);
  const tagsComma = cleanTags.join(", ");
  const hashtagsSpace = cleanTags.map((t) => `#${t.replace(/\s+/g, "")}`).join(" ");

  // 6) 전체 한번에 복사 (모바일 앱 붙여넣기 후 사진만 사이에 끼워 넣는 방식)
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

  const titleLen = (post.selectedTitle || "").trim().length;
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

  const balanced = (c.pros || []).filter(Boolean).length >= 2 && (c.cons || []).filter(Boolean).length >= 1;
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
