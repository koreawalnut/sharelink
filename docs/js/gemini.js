/**
 * Gemini Vision REST API 직접 호출 + 네이버 SEO 수동 프롬프트 생성 + 외부 AI 응답 파서 + 데모 생성기
 */

const TONE_GUIDES = {
  friendly: "친근하고 편안한 이웃 블로거 말투 ('~했어요', '~더라고요', 과하지 않은 공감 표현)",
  honest: "솔직하고 담백한 실사용 리뷰어 말투 (장점과 아쉬운 점을 객관적으로 균형 있게 서술)",
  informative: "깔끔하고 정보 정리 중심의 말투 (핵심 포인트, 구매 체크리스트 강조)",
};

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title_candidates: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "네이버 검색 노출을 고려한 서로 다른 스타일의 제목 후보 3개",
    },
    selected_title: { type: "STRING", description: "가장 추천하는 대표 제목 1개" },
    summary_quote: { type: "STRING", description: "상단 핵심 한 줄 요약" },
    intro_paragraphs: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "도입부 문단 2~3개 (1~2문장 단위)",
    },
    photo_sections: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          image_index: { type: "INTEGER" },
          subheading: { type: "STRING" },
          caption: { type: "STRING" },
          alt_text: { type: "STRING" },
          body_paragraphs: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["image_index", "subheading", "caption", "alt_text", "body_paragraphs"],
      },
    },
    pros: { type: "ARRAY", items: { type: "STRING" } },
    cons: { type: "ARRAY", items: { type: "STRING" } },
    recommended_for: { type: "ARRAY", items: { type: "STRING" } },
    faqs: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "STRING" },
          answer: { type: "STRING" },
        },
        required: ["question", "answer"],
      },
    },
    closing_paragraphs: { type: "ARRAY", items: { type: "STRING" } },
    cta_label: { type: "STRING" },
    tags: { type: "ARRAY", items: { type: "STRING" } },
    threads_post: { type: "STRING" },
    needs_user_check: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: [
    "title_candidates",
    "selected_title",
    "summary_quote",
    "intro_paragraphs",
    "photo_sections",
    "pros",
    "cons",
    "recommended_for",
    "faqs",
    "closing_paragraphs",
    "cta_label",
    "tags",
    "threads_post",
    "needs_user_check",
  ],
};

export function parseKeywords(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[,\n]+/);
  return Array.from(new Set(arr.map((x) => String(x).replace(/^#/, "").trim()).filter(Boolean)));
}

export function buildSeoPrompt({
  productName,
  category,
  priceText,
  tone,
  userMemo,
  photos = [],
  mainKeyword = "",
  subKeywords = [],
  searchIntent = "",
  includeJsonTemplate = false,
}) {
  const toneDesc = TONE_GUIDES[tone] || TONE_GUIDES.honest;
  const cleanName = (productName || "").trim() || "토스쇼핑 상품";
  const cleanMainKw = (mainKeyword || "").trim() || cleanName;
  const cleanSubs = parseKeywords(subKeywords);
  const subKwText = cleanSubs.length
    ? cleanSubs.join(", ")
    : "(상품명과 카테고리에 어울리는 롱테일 서브 키워드 3~4개 자체 도출)";
  const intentText =
    (searchIntent || "").trim() ||
    `'${cleanMainKw}' 구매 전 실물 후기·장단점·가성비가 궁금한 검색자`;

  const photoCount = photos.length || 3;
  const photoLines = photos.length
    ? photos.map((p) => `- 사진 ${p.index}: ${p.name} (${p.width}x${p.height}px)`).join("\n")
    : "- 사진 1~3: 함께 첨부한 상품 사진 순서대로 1번부터 매칭";

  const memoBlock =
    (userMemo || "").trim() ||
    "(별도 사용자 메모 없음 — 사진에서 직접 보이는 사실만 서술하고, 실사용 소감은 [직접 경험 보완]으로 표시)";

  let prompt = `당신은 네이버 블로그 상위 노출 기준(C-Rank, D.I.A.+ 경험 정보, 스마트블록 SEO, 모바일 체류시간)과 공정위 추천·보증 심사지침을 정확히 이해하는 전문 리뷰 에디터입니다.

첨부된 상품 사진들과 아래 정보를 바탕으로 **네이버 검색 SEO에 최적화된 블로그 리뷰 초안**을 작성하세요.

[상품 및 SEO 타깃 정보]
- 상품명: ${cleanName}
- 카테고리: ${category}
- 참고 가격대: ${priceText || "미입력"}
- 메인 타깃 키워드: ${cleanMainKw}
- 서브·롱테일 키워드: ${subKwText}
- 타깃 검색 의도(독자 고민): ${intentText}
- 말투: ${toneDesc}
- 첨부된 사진 (${photoCount}장):
${photoLines}
- 사용자 실사용 메모:
${memoBlock}

[네이버 블로그 SEO + 신뢰도 필수 작성 규칙]
1. 네이버 SEO 제목·키워드 배치 (어뷰징 금지):
   - title_candidates 3개는 각 20~38자 이내로 작성하고, 메인 타깃 키워드('${cleanMainKw}')를 제목 앞쪽(15자 이내)에 자연스럽게 배치하세요.
   - 3개 제목은 ① 실사용 후기형 ② 구매 전 체크리스트형 ③ 문제해결/비교형으로 차별화하세요.
   - 본문 전체에서 메인 키워드는 4~6회 자연 분산 배치하고(10회 이상 도배 금지), 서브 키워드는 소제목·사진 설명·FAQ에 1~2회씩 자연스럽게 녹이세요.
   - photo_sections의 alt_text에는 사진 설명 + 핵심 키워드를 자연 문장으로 넣으세요.
2. 사실 기반 작성 (환각 절대 금지):
   - 사진에서 직접 확인되는 외관·색상·구성·디테일과 사용자 메모에 적힌 내용만 사실로 서술하세요.
   - 메모에 없는 사용 기간("한 달 써보니"), 측정 수치, 할인율, 효능을 지어내지 마세요.
   - 확인이 필요한 내용은 본문에 [직접 확인/입력] 표기를 남기고 needs_user_check에 적어주세요.
3. 모바일 체류시간(Dwell Time) 최적화:
   - 도입부 첫 2~3문장은 독자의 검색 고민('${intentText}')에 공감하며 끝까지 읽고 싶게 여세요.
   - 모든 문단은 스마트폰 가독성을 위해 1~2문장(40~85자 내외)으로 짧게 끊으세요.
   - 과장 광고 문구("무조건 사세요", "역대급 최저가", "100% 만족") 금지.
4. 사진 매칭 & 신뢰도 구조 (D.I.A.+):
   - photo_sections는 첨부된 사진 수(${photoCount}장)에 맞춰 image_index 1~${photoCount}를 빠짐없이 작성하세요.
   - 장점(pros) 3~4개와 함께 아쉬운 점 또는 구매 전 유의사항(cons)을 반드시 2개 이상 솔직하게 포함하세요.
   - faqs는 실제 네이버 검색자가 자주 묻는 구매 전 질문 2~3개로 작성하세요.
   - tags는 # 제외 메인·서브·연관 검색어 10~12개, threads_post는 블로그 초기 유입을 보내는 3~5줄 스레드/SNS 홍보문구로 작성하세요.
   - 대가성 문구는 앱이 상·하단에 자동 삽입하므로 본문에 중복 작성하지 마세요.`;

  if (includeJsonTemplate) {
    prompt += `

[출력 형식 — 매우 중요]
반드시 아래 JSON 구조와 동일한 키 이름을 사용하여, 다른 설명 없이 \`\`\`json ... \`\`\` 코드블록 하나만 출력하세요.

\`\`\`json
{
  "title_candidates": ["제목 후보 1", "제목 후보 2", "제목 후보 3"],
  "selected_title": "추천 1순위 제목",
  "summary_quote": "상단 인용구용 핵심 한 줄 요약",
  "intro_paragraphs": ["도입 문단 1", "도입 문단 2"],
  "photo_sections": [
    {
      "image_index": 1,
      "subheading": "1. 소제목 (서브 키워드 자연 포함)",
      "caption": "사진 아래 짧은 캡션",
      "alt_text": "SEO용 사진 대체 텍스트",
      "body_paragraphs": ["짧은 문단 1", "짧은 문단 2"]
    }
  ],
  "pros": ["장점 1", "장점 2", "장점 3"],
  "cons": ["아쉬운 점 또는 고려할 점 1", "아쉬운 점 2"],
  "recommended_for": ["추천 대상 1", "추천 대상 2"],
  "faqs": [
    {"question": "구매 전 자주 묻는 질문 1", "answer": "솔직하고 구체적인 답변 1"},
    {"question": "구매 전 자주 묻는 질문 2", "answer": "솔직하고 구체적인 답변 2"}
  ],
  "closing_paragraphs": ["마무리 문단 1", "자연스러운 링크 안내 문단 2"],
  "cta_label": "👉 토스쇼핑에서 ${cleanName} 상세 정보 확인하기",
  "tags": ["메인키워드", "서브키워드1", "연관태그", "토스쇼핑", "실물리뷰"],
  "threads_post": "스레드/SNS 초기 유입용 3~5줄 홍보 문구",
  "needs_user_check": ["발행 전 직접 확인할 항목 1"]
}
\`\`\`
(photo_sections 배열에는 사진 1번부터 ${photoCount}번까지 총 ${photoCount}개 객체를 모두 포함해 주세요.)`;
  }

  return prompt;
}

export function parseExternalAiResponse(rawText, productName, photos = []) {
  const text = String(rawText || "").trim();
  if (!text) {
    throw new Error("외부 AI 응답 내용을 붙여넣어 주세요.");
  }

  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : text;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(
      "붙여넣은 내용에서 JSON 객체({ ... })를 찾지 못했습니다. AI가 출력한 ```json ... ``` 블록을 복사해 넣어 주세요."
    );
  }

  const jsonSlice = candidate.slice(start, end + 1);
  const cleaned = jsonSlice.replace(/,\s*([}\]])/g, "$1");

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(
      `JSON 형식을 해석하지 못했습니다 (${err.message}). AI 답변이 중간에 끊기지 않았는지 확인해 주세요.`
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("최상위 JSON 구조가 객체({...})가 아닙니다.");
  }

  return normalizeContent(parsed, productName, photos);
}

export async function generateWithGemini({
  apiKey,
  model = "gemini-helium",
  productName,
  category,
  priceText,
  tone,
  userMemo,
  photos,
  mainKeyword = "",
  subKeywords = [],
  searchIntent = "",
}) {
  const cleanModel = (model || "gemini-helium").trim().replace(/^models\//, "");
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    cleanModel
  )}:generateContent`;

  const parts = [
    {
      text: buildSeoPrompt({
        productName,
        category,
        priceText,
        tone,
        userMemo,
        photos,
        mainKeyword,
        subKeywords,
        searchIntent,
        includeJsonTemplate: false,
      }),
    },
  ];
  for (const photo of photos) {
    parts.push({ text: `[사진 ${photo.index}: ${photo.name}]` });
    parts.push({
      inlineData: {
        mimeType: "image/jpeg",
        data: photo.aiBase64,
      },
    });
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.6,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = payload?.error?.message || `HTTP ${res.status}`;
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error(`API 키 또는 모델 설정 오류입니다. 설정 탭을 확인해 주세요. (${errMsg})`);
    }
    if (res.status === 429) {
      throw new Error(`Gemini 무료 호출 한도를 잠시 초과했습니다. 잠시 후 다시 시도해 주세요. (${errMsg})`);
    }
    throw new Error(`Gemini 요청 실패: ${errMsg}`);
  }

  const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error("Gemini 응답에서 본문을 추출하지 못했습니다. 사진이나 입력을 확인해 주세요.");
  }

  return normalizeContent(JSON.parse(text), productName, photos);
}

export async function testGeminiApiKey(apiKey, model = "gemini-helium") {
  const cleanModel = (model || "gemini-helium").trim().replace(/^models\//, "");
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    cleanModel
  )}:generateContent`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "OK" }] }],
      generationConfig: { maxOutputTokens: 8 },
    }),
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload?.error?.message || `HTTP ${res.status}`);
  }
  return true;
}

export function generateDemoContent({
  productName,
  category,
  priceText,
  tone,
  userMemo,
  photos,
  mainKeyword = "",
  subKeywords = [],
}) {
  const name = (productName || "").trim() || "토스쇼핑 추천 상품";
  const kw = (mainKeyword || "").trim() || name;
  const subs = parseKeywords(subKeywords);
  const cat = (category || "").trim() || "생활용품";
  const memoLines = (userMemo || "")
    .split(/\r?\n/)
    .map((s) => s.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  const priceNote = (priceText || "").trim()
    ? `참고 가격대는 ${priceText.trim()} 선으로 확인했습니다.`
    : "가격은 토스쇼핑 특가·쿠폰 여부에 따라 달라질 수 있어 아래 링크에서 확인하시는 편이 정확합니다.";

  const titles = [
    `${kw} 실물 후기, 직접 살펴본 장단점 정리`,
    `${kw} 구매 전 체크 포인트 ${Math.max(3, photos.length)}가지`,
    `${kw} 솔직 사용 메모 (${cat} 추천 체크)`,
  ];

  const intro = [
    tone === "informative"
      ? `최근 ${cat} 카테고리에서 관심이 높은 ${kw}(${name})의 실물 사진과 핵심 특징을 정리했습니다.`
      : `요즘 ${cat} 쪽에서 많이 찾는 ${kw}(${name})을(를) 직접 찍은 사진과 함께 정리해 봤어요.`,
    `${priceNote} 과장된 홍보 대신 실제 사진 기준 장점과 미리 체크할 점을 담았습니다.`,
  ];
  if (subs.length) {
    intro.push(`특히 ${subs.slice(0, 2).join(", ")} 키워드로 찾으시는 분들께 도움이 되도록 실물 위주로 정리했습니다.`);
  }
  if (memoLines[0]) {
    intro.push(`직접 살펴보면서 가장 먼저 와닿았던 포인트는 '${memoLines[0]}' 부분이었습니다.`);
  }

  const angles = [
    ["첫인상과 전체 외관", "전체적인 디자인과 마감 상태"],
    ["가까이서 본 디테일", "소재감과 세부 마감 포인트"],
    ["실제 활용 모습", "일상 공간에서 사용하는 장면"],
    ["구성 및 크기감", "한눈에 보는 크기와 구성"],
    ["추가 체크 컷", "구매 전 참고하면 좋은 디테일"],
  ];

  const photoSections = photos.map((p, idx) => {
    const [head, cap] = angles[idx % angles.length];
    const orient = p.height > p.width ? "세로 컷" : "가로 컷";
    const subHint = subs[idx] ? ` (${subs[idx]})` : "";
    const body = [
      `${kw}의 ${head}을 사진(${orient})으로 확인해 보면 전체적으로 군더더기 없는 구성을 볼 수 있습니다.`,
    ];
    if (memoLines[idx]) {
      body.push(`실제 체감한 부분으로는 '${memoLines[idx]}' 점이 인상적이었습니다.`);
    } else {
      body.push("[직접 경험 보완] 이 사진에서 독자에게 알려주고 싶은 실물 느낌을 1~2줄 덧붙여 보세요.");
    }
    return {
      image_index: p.index,
      subheading: `${p.index}. ${kw} ${head}${subHint}`,
      caption: `${kw} — ${cap}`,
      alt_text: `${kw} ${head} 실물 사진 ${p.index}`,
      body_paragraphs: body,
    };
  });

  const pros = [
    `사진으로 확인되는 깔끔한 마감과 ${cat} 용도에 맞춘 실용적인 구성`,
    "토스 앱 간편결제로 빠르게 상세 옵션과 후기를 확인·구매할 수 있음",
  ];
  if (memoLines[0]) {
    pros.unshift(`직접 체감한 장점: ${memoLines[0]}`);
  } else {
    pros.push("[직접 확인/입력] 실사용하면서 가장 만족스러웠던 포인트 1가지를 적어 보세요.");
  }

  const cons = [
    "토스쇼핑 판매 시점에 따라 특가·쿠폰 적용가가 달라질 수 있음",
    "[직접 확인/입력] 쓰면서 아쉬웠던 점이나 호불호가 갈릴 요소를 1가지 적어 주세요.",
  ];

  const tags = Array.from(
    new Set(
      [
        kw.replace(/\s+/g, ""),
        name.replace(/\s+/g, ""),
        `${kw}후기`.replace(/\s+/g, ""),
        ...subs.map((s) => s.replace(/\s+/g, "")),
        cat.replace(/\s+/g, ""),
        "토스쇼핑",
        "토스쇼핑추천",
        "토스쉐어링크",
        "실물리뷰",
        "구매전체크",
      ].filter(Boolean)
    )
  ).slice(0, 12);

  return {
    title_candidates: titles,
    selected_title: titles[0],
    summary_quote: `${kw} 실물 사진으로 정리한 장단점 및 구매 전 체크리스트`,
    intro_paragraphs: intro,
    photo_sections: photoSections,
    pros,
    cons,
    recommended_for: [
      `복잡한 비교 없이 실용적인 ${kw}을(를) 찾고 있는 분`,
      "토스쇼핑 간편결제·적립 혜택을 자주 이용하는 분",
    ],
    faqs: [
      {
        question: `${kw} 구매 전 꼭 확인할 부분은 무엇인가요?`,
        answer: "옵션별 구성품 차이와 상세 사이즈, 배송 일정은 판매자 페이지에서 최신 정보로 확인하는 편이 안전합니다.",
      },
      {
        question: "가격이나 할인 혜택은 항상 동일한가요?",
        answer: "타임특가나 쿠폰 적용 여부에 따라 수시로 변동되므로 아래 링크에서 현재가를 확인해 보세요.",
      },
    ],
    closing_paragraphs: [
      `지금까지 ${kw} 실물 사진과 구매 전 체크할 포인트를 정리해 보았습니다.`,
      "현재 판매 가격과 상세 옵션, 구매자 후기는 아래 토스쇼핑 링크에서 바로 확인하실 수 있습니다.",
    ],
    cta_label: `👉 토스쇼핑에서 ${name} 상세 보기`,
    tags,
    threads_post: `요즘 찾던 ${kw}, 직접 사진 찍어 장단점 정리해 봤어요.\n좋았던 점은 물론 구매 전 체크할 포인트까지 솔직하게 담았습니다.\n자세한 실물 사진과 후기는 네이버 블로그에서 확인해 보세요 👇\n#토스쇼핑 #${cat.replace(/\s+/g, "")}`,
    needs_user_check: [
      "현재 데모 모드로 생성되었습니다. API 비용 없이 쓰시려면 'SEO 프롬프트 직접 질문' 모드로 Gemini/ChatGPT 웹을 이용해 보세요.",
      "본문 내 [직접 경험 보완] / [직접 확인/입력] 문구를 본인 경험으로 1~2줄 수정 후 발행하세요.",
      "토스 앱의 '공개된 곳에 공유하기'로 발급한 쉐어링크인지 확인하세요.",
    ],
  };
}

function asStrList(val) {
  if (Array.isArray(val)) return val.map((x) => String(x || "").trim()).filter(Boolean);
  if (typeof val === "string" && val.trim()) {
    return val
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeContent(raw, productName, photos) {
  const safe = raw && typeof raw === "object" ? raw : {};
  const titles = asStrList(safe.title_candidates);
  const selectedTitle = String(safe.selected_title || titles[0] || `${productName} 실물 리뷰`).trim();
  if (!titles.length) titles.push(selectedTitle);

  const rawPhotoSections = Array.isArray(safe.photo_sections) ? safe.photo_sections : [];
  const targetPhotos = photos.length
    ? photos
    : rawPhotoSections.map((_, i) => ({ index: i + 1, name: `사진 ${i + 1}` }));

  const normalizedPhotos = targetPhotos.map((p, idx) => {
    const found =
      rawPhotoSections.find((s) => Number(s?.image_index) === p.index) || rawPhotoSections[idx] || {};
    const body = asStrList(found.body_paragraphs);
    return {
      image_index: p.index,
      subheading: String(found.subheading || `${p.index}. ${productName} 실물 포인트`).trim(),
      caption: String(found.caption || `${productName} 실물 사진 ${p.index}`).trim(),
      alt_text: String(found.alt_text || `${productName} 사진 ${p.index}`).trim(),
      body_paragraphs: body.length
        ? body
        : ["[직접 경험 보완] 이 사진의 실물 디테일을 1~2줄 적어 주세요."],
    };
  });

  return {
    title_candidates: titles,
    selected_title: selectedTitle,
    summary_quote: String(safe.summary_quote || "").trim(),
    intro_paragraphs: asStrList(safe.intro_paragraphs),
    photo_sections: normalizedPhotos,
    pros: asStrList(safe.pros),
    cons: asStrList(safe.cons),
    recommended_for: asStrList(safe.recommended_for),
    faqs: Array.isArray(safe.faqs)
      ? safe.faqs
          .map((f) => ({
            question: String(f?.question || "").trim(),
            answer: String(f?.answer || "").trim(),
          }))
          .filter((f) => f.question || f.answer)
      : [],
    closing_paragraphs: asStrList(safe.closing_paragraphs),
    cta_label: String(safe.cta_label || `👉 토스쇼핑에서 ${productName} 상세 보기`).trim(),
    tags: asStrList(safe.tags)
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean),
    threads_post: String(safe.threads_post || "").trim(),
    needs_user_check: asStrList(safe.needs_user_check),
  };
}
