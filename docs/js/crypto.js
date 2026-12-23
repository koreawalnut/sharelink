/**
 * 브라우저 로컬 키 보관소 (BYOK + 선택적 PIN AES-GCM 암호화)
 * - API 키는 절대 서버나 GitHub로 전송되지 않고 현재 기기(localStorage)에만 보관됩니다.
 * - PIN 잠금을 켜면 PBKDF2(SHA-256) + AES-256-GCM으로 암호화하여 저장합니다.
 */

const VAULT_KEY = "sharelink_pwa_vault_v1";
const PREFS_KEY = "sharelink_pwa_prefs_v1";

export const DEFAULT_DISCLOSURE =
  "이 포스팅은 토스 쉐어링크 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.";

export const DEFAULT_PREFS = {
  model: "gemini-2.5-flash",
  disclosureText: DEFAULT_DISCLOSURE,
  defaultTone: "honest",
  defaultCategory: "생활용품",
};

function bytesToBase64(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isWebCryptoAvailable() {
  return Boolean(window.crypto && window.crypto.subtle);
}

async function deriveAesKey(pin, saltBytes) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    enc.encode(pin),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  return window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 150000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export function getVaultMeta() {
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) {
    return { configured: false, mode: "none" };
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed.mode === "pin" && parsed.ciphertext && parsed.salt && parsed.iv) {
      return { configured: true, mode: "pin", updatedAt: parsed.updatedAt || "" };
    }
    if (parsed.mode === "plain" && parsed.apiKey) {
      return { configured: true, mode: "plain", updatedAt: parsed.updatedAt || "" };
    }
    if (parsed.mode === "demo") {
      return { configured: true, mode: "demo", updatedAt: parsed.updatedAt || "" };
    }
  } catch {
    // 손상된 값은 미설정으로 처리
  }
  return { configured: false, mode: "none" };
}

export async function saveApiKeyWithPin(apiKey, pin) {
  const trimmedKey = (apiKey || "").trim();
  const trimmedPin = (pin || "").trim();
  if (!trimmedKey) throw new Error("Gemini API 키를 입력해 주세요.");
  if (!/^\d{4,8}$/.test(trimmedPin)) {
    throw new Error("PIN은 숫자 4~8자리로 입력해 주세요.");
  }
  if (!isWebCryptoAvailable()) {
    throw new Error("현재 브라우저는 HTTPS 보안 환경이 아니어서 PIN 암호화를 사용할 수 없습니다.");
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(trimmedPin, salt);
  const encoded = new TextEncoder().encode(trimmedKey);
  const cipherBuf = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, encoded);

  const payload = {
    mode: "pin",
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(payload));
  return payload;
}

export function saveApiKeyPlain(apiKey) {
  const trimmedKey = (apiKey || "").trim();
  if (!trimmedKey) throw new Error("Gemini API 키를 입력해 주세요.");
  const payload = {
    mode: "plain",
    apiKey: trimmedKey,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(payload));
  return payload;
}

export function saveDemoMode() {
  const payload = {
    mode: "demo",
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(payload));
  return payload;
}

export async function unlockVault(pin = "") {
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) throw new Error("저장된 설정이 없습니다.");
  const parsed = JSON.parse(raw);

  if (parsed.mode === "demo") {
    return { mode: "demo", apiKey: "" };
  }
  if (parsed.mode === "plain") {
    return { mode: "plain", apiKey: parsed.apiKey || "" };
  }
  if (parsed.mode === "pin") {
    if (!isWebCryptoAvailable()) {
      throw new Error("HTTPS 환경에서만 PIN 잠금 해제가 가능합니다.");
    }
    const salt = base64ToBytes(parsed.salt);
    const iv = base64ToBytes(parsed.iv);
    const ciphertext = base64ToBytes(parsed.ciphertext);
    const aesKey = await deriveAesKey((pin || "").trim(), salt);
    try {
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        aesKey,
        ciphertext
      );
      const apiKey = new TextDecoder().decode(plainBuf);
      return { mode: "pin", apiKey };
    } catch {
      throw new Error("PIN 번호가 올바르지 않습니다.");
    }
  }
  throw new Error("알 수 없는 보관함 형식입니다.");
}

export function clearVault() {
  localStorage.removeItem(VAULT_KEY);
}

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(nextPrefs) {
  const merged = { ...loadPrefs(), ...nextPrefs };
  localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
  return merged;
}
