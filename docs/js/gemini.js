/**
 * Gemini Vision REST API 직접 호출 클라이언트 (GitHub Pages CORS 호환) + 데모 생성기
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

function buildPrompt({ productName, category, priceText, tone, userMemo, photos }) {
  const toneDesc = TONE_GUIDES[tone] || TONE_GUIDES.honest;
  const photoLines = photos
    .map((p) => `- 사진 ${p.index}: ${p.name} (${p.width}x${p.height}px)`)
    .join("\n");
  const memoBlock =
    (userMemo || "").trim() ||
    "(별도 사용자 메모 없음 — 사진에서 직접 보이는 사실만 서술하고, 실사용 소감은 [직접 경험 보완]으로 표시)";

  return `당신은 모바일 네이버 블로그 상위 노출 기준(D.I.A.+ 경험 정보, 모바일 가독성)과 공정위 추천·보증 심사지침을 잘 이해하는 전문 리뷰 에디터입니다.

업로드된 상품 사진들과 사용자 메모를 바탕으로 **모바일 네이버 블로그 앱에 바로 붙여넣기 좋은 리뷰 초안**을 JSON 스키마에 맞춰 작성하세요.

[입력 정보]
- 상품명: ${productName}
- 카테고리: ${category}
- 참고 가격대: ${priceText || "미입력"}
- 말투: ${toneDesc}
- 업로드된 사진 (${photos.length}장):
${photoLines}
- 사용자 실사용 메모:
${memoBlock}

[필수 작성 규칙]
1. 사실 기반 작성 (환각 절대 금지):
   - 사진에서 직접 확인되는 외관·색상·구성·디테일과 사용자 메모에 적힌 내용만 사실로 서술하세요.
   - 메모에 없는 사용 기간("한 달 써보니"), 측정 수치, 할인율, 효능을 지어내지 마세요.
   - 확인이 필요한 내용은 본문에 자연스럽게 [직접 확인/입력] 표기를 남기고 needs_user_check에 적어주세요.
2. 모바일 네이버 블로그 가독성:
   - 모든 문단은 스마트폰에서 읽기 편하도록 1~2문장(40~80자 내외)으로 짧게 끊으세요.
   - 과장 광고 문구("무조건 사세요", "역대급 최저가", "100% 만족") 및 스팸성 키워드 반복 금지.
3. 사진 매칭:
   - photo_sections는 업로드된 사진 수(${photos.length}장)에 맞춰 image_index 1~${photos.length}를 빠짐없이 작성하세요.
4. 신뢰도 구성:
   - 장점(pros) 3~4개와 함께 아쉬운 점 또는 구매 전 유의사항(cons)을 반드시 2개 이상 솔직하게 포함하세요.
   - title_candidates는 네이버 검색 친화 제목 3개(20~38자, 핵심 키워드 앞배치), tags는 # 제외 10~12개로 작성하세요.
   - threads_post는 작성한 블로그 글로 초기 유입을 보내는 3~5줄 스레드/SNS 홍보문구로 작성하세요.
   - 대가성 문구는 앱이 자동으로 앞뒤에 붙이므로 본문에 중복 작성하지 마세요.`;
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
}) {
  const cleanModel = (model || "gemini-helium").trim().replace(/^models\//, "");
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    cleanModel
  )}:generateContent`;

  const parts = [{ text: buildPrompt({ productName, category, priceText, tone, userMemo, photos }) }];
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

export function generateDemoContent({ productName, category, priceText, tone, userMemo, photos }) {
  const name = (productName || "").trim() || "토스쇼핑 추천 상품";
  const cat = (category || "").trim() || "생활용품";
  const memoLines = (userMemo || "")
    .split(/\r?\n/)
    .map((s) => s.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  const priceNote = (priceText || "").trim()
    ? `참고 가격대는 ${priceText.trim()} 선으로 확인했습니다.`
    : "가격은 토스쇼핑 특가·쿠폰 여부에 따라 달라질 수 있어 아래 링크에서 확인하시는 편이 정확합니다.";

  const titles = [
    `${name} 실물 후기, 직접 살펴본 장단점 정리`,
    `토스쇼핑 ${name} 구매 전 체크 포인트 ${Math.max(3, photos.length)}가지`,
    `${cat} 고민 중이라면? ${name} 솔직 사용 메모`,
  ];

  const intro = [
    tone === "informative"
      ? `최근 ${cat} 카테고리에서 관심이 많았던 ${name}의 실물 사진과 핵심 특징을 정리했습니다.`
      : `요즘 ${cat} 쪽에서 눈여겨보던 ${name}을(를) 직접 찍은 사진과 함께 정리해 봤어요.`,
    `${priceNote} 과장된 홍보 대신 실제 사진 기준 장점과 미리 체크할 점을 담았습니다.`,
  ];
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
    const body = [
      `사진(${orient})에서 보이는 것처럼 전체적으로 군더더기 없는 ${head}을 확인할 수 있습니다.`,
    ];
    if (memoLines[idx]) {
      body.push(`실제 체감한 부분으로는 '${memoLines[idx]}' 점이 인상적이었습니다.`);
    } else {
      body.push("[직접 경험 보완] 이 사진에서 독자에게 알려주고 싶은 실물 느낌을 1~2줄 덧붙여 보세요.");
    }
    return {
      image_index: p.index,
      subheading: `${p.index}. ${name} ${head}`,
      caption: `${name} — ${cap}`,
      alt_text: `${name} ${head} 실물 사진 ${p.index}`,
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
        name.replace(/\s+/g, ""),
        `${name}후기`.replace(/\s+/g, ""),
        `${name}리뷰`.replace(/\s+/g, ""),
        cat.replace(/\s+/g, ""),
        "토스쇼핑",
        "토스쇼핑추천",
        "토스쉐어링크",
        "실물리뷰",
        "구매전체크",
        "생활템추천",
      ].filter(Boolean)
    )
  );

  return {
    title_candidates: titles,
    selected_title: titles[0],
    summary_quote: `${name} 실물 사진으로 정리한 장단점 및 구매 전 체크리스트`,
    intro_paragraphs: intro,
    photo_sections: photoSections,
    pros,
    cons,
    recommended_for: [
      `복잡한 비교 없이 실용적인 ${cat}을(를) 찾고 있는 분`,
      "토스쇼핑 간편결제·적립 혜택을 자주 이용하는 분",
    ],
    faqs: [
      {
        question: `${name} 구매 전 꼭 확인할 부분은 무엇인가요?`,
        answer: "옵션별 구성품 차이와 상세 사이즈, 배송 일정은 판매자 페이지에서 최신 정보로 확인하는 편이 안전합니다.",
      },
      {
        question: "가격이나 할인 혜택은 항상 동일한가요?",
        answer: "타임특가나 쿠폰 적용 여부에 따라 수시로 변동되므로 아래 링크에서 현재가를 확인해 보세요.",
      },
    ],
    closing_paragraphs: [
      `지금까지 ${name} 실물 사진과 구매 전 체크할 포인트를 정리해 보았습니다.`,
      "현재 판매 가격과 상세 옵션, 구매자 후기는 아래 토스쇼핑 링크에서 바로 확인하실 수 있습니다.",
    ],
    cta_label: `👉 토스쇼핑에서 ${name} 상세 보기`,
    tags,
    threads_post: `요즘 찾던 ${name}, 직접 사진 찍어 장단점 정리해 봤어요.\n좋았던 점은 물론 구매 전 체크할 포인트까지 솔직하게 담았습니다.\n자세한 실물 사진과 후기는 네이버 블로그에서 확인해 보세요 👇\n#토스쇼핑 #${cat.replace(/\s+/g, "")}`,
    needs_user_check: [
      "현재 데모 모드로 생성되었습니다. 설정 탭에서 Gemini API 키를 입력하면 실제 사진 내용을 분석해 작성합니다.",
      "본문 내 [직접 경험 보완] / [직접 확인/입력] 문구를 본인 경험으로 1~2줄 수정 후 발행하세요.",
      "토스 앱의 '공개된 곳에 공유하기'로 발급한 쉐어링크인지 확인하세요.",
    ],
  };
}

function normalizeContent(raw, productName, photos) {
  const safe = raw && typeof raw === "object" ? raw : {};
  const titles = Array.isArray(safe.title_candidates) && safe.title_candidates.length
    ? safe.title_candidates.map(String)
    : [`${productName} 실물 리뷰`];

  const photoSections = Array.isArray(safe.photo_sections) ? safe.photo_sections : [];
  const normalizedPhotos = photos.map((p, idx) => {
    const found =
      photoSections.find((s) => Number(s.image_index) === p.index) || photoSections[idx] || {};
    return {
      image_index: p.index,
      subheading: String(found.subheading || `${p.index}. ${productName} 실물 포인트`),
      caption: String(found.caption || `${productName} 실물 사진 ${p.index}`),
      alt_text: String(found.alt_text || `${productName} 사진 ${p.index}`),
      body_paragraphs: Array.isArray(found.body_paragraphs)
        ? found.body_paragraphs.map(String).filter((x) => x.trim())
        : [],
    };
  });

  return {
    title_candidates: titles,
    selected_title: String(safe.selected_title || titles[0]),
    summary_quote: String(safe.summary_quote || ""),
    intro_paragraphs: Array.isArray(safe.intro_paragraphs) ? safe.intro_paragraphs.map(String) : [],
    photo_sections: normalizedPhotos,
    pros: Array.isArray(safe.pros) ? safe.pros.map(String) : [],
    cons: Array.isArray(safe.cons) ? safe.cons.map(String) : [],
    recommended_for: Array.isArray(safe.recommended_for) ? safe.recommended_for.map(String) : [],
    faqs: Array.isArray(safe.faqs)
      ? safe.faqs.map((f) => ({ question: String(f.question || ""), answer: String(f.answer || "") }))
      : [],
    closing_paragraphs: Array.isArray(safe.closing_paragraphs)
      ? safe.closing_paragraphs.map(String)
      : [],
    cta_label: String(safe.cta_label || `토스쇼핑에서 ${productName} 상세 보기`),
    tags: Array.isArray(safe.tags)
      ? safe.tags.map((t) => String(t).replace(/^#/, "").trim()).filter(Boolean)
      : [],
    threads_post: String(safe.threads_post || ""),
    needs_user_check: Array.isArray(safe.needs_user_check) ? safe.needs_user_check.map(String) : [],
  };
}
