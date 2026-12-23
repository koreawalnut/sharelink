/**
 * 브라우저 내 이미지 리사이징 및 EXIF(위치·기기정보) 제거
 * - Gemini Vision 전송용(최대 1024px JPEG base64)
 * - IndexedDB 저장 및 복사 카드 미리보기용 썸네일(최대 360px Data URL)
 */

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`이미지를 읽을 수 없습니다: ${file.name}`));
    };
    img.src = url;
  });
}

function drawResizedDataUrl(source, maxWidth, quality) {
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;
  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const dstW = Math.max(1, Math.round(srcW * scale));
  const dstH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = dstW;
  canvas.height = dstH;
  const ctx = canvas.getContext("2d");
  // PNG 투명 배경을 흰색으로 채운 뒤 JPEG 변환 (EXIF 자동 제거)
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, dstW, dstH);
  ctx.drawImage(source, 0, 0, dstW, dstH);

  return {
    dataUrl: canvas.toDataURL("image/jpeg", quality),
    width: dstW,
    height: dstH,
  };
}

export async function preparePhotoForUpload(file, index) {
  if (!file || (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic)$/i.test(file.name))) {
    throw new Error(`지원하지 않는 이미지 파일입니다: ${file?.name || "알 수 없음"}`);
  }

  let bitmap = null;
  try {
    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch {
        bitmap = null;
      }
    }
    const source = bitmap || (await loadImageElement(file));
    const aiVer = drawResizedDataUrl(source, 1024, 0.82);
    const thumbVer = drawResizedDataUrl(source, 360, 0.72);
    const aiBase64 = aiVer.dataUrl.split(",")[1] || "";

    return {
      index,
      name: file.name || `photo_${index}.jpg`,
      width: aiVer.width,
      height: aiVer.height,
      aiBase64,
      thumbDataUrl: thumbVer.dataUrl,
      approxKb: Math.round((aiBase64.length * 0.75) / 1024),
    };
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}
