import { PaymentMethod } from '../types/cashier';

const LS_VOICE_ENABLED_KEY = 'sc360_voice_enabled_v1';

export const PAYMENT_VOICE_SCRIPTS: Record<PaymentMethod, string> = {
  cash: 'ขอบคุณครับที่ใช้บริการ อย่าลืมกดดาวให้พี่แกร็บด้วยนะครับ ดาวเต็มห้าดวงนะครับ!',
  qr: 'โอนเรียบร้อยแล้ว ขอบคุณมากครับ อย่าลืมกดดาวเป็นกำลังใจให้พี่ด้วยนะครับ!',
  mixed: 'ขอบคุณมากครับ ชำระเรียบร้อยแล้ว อย่าลืมกดดาวให้พี่แกร็บด้วยนะครับ!',
};

interface VoiceSelection {
  voice: SpeechSynthesisVoice | null;
  isKnownMale: boolean;
}

const MALE_VOICE_HINT = /niwat|pattara|sarawut|somchai|narong|male|man|boy|wavenet-b|standard-b|neural2-b/i;
const FEMALE_VOICE_HINT = /premwadee|achara|kanya|female|woman|girl|wavenet-a|standard-a|wavenet-c|standard-c/i;

let pendingSpeakTimer: ReturnType<typeof setTimeout> | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;

export function isVoiceAnnouncementSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function loadVoiceEnabled(): boolean {
  try {
    const raw = localStorage.getItem(LS_VOICE_ENABLED_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveVoiceEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(LS_VOICE_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors gracefully
  }
}

function selectThaiVoice(voices: SpeechSynthesisVoice[]): VoiceSelection {
  if (!voices || voices.length === 0) {
    return { voice: null, isKnownMale: false };
  }

  const thaiVoices = voices.filter(
    (v) => /^th([-_]|$)/i.test(v.lang) || /thai|ไทย/i.test(v.name)
  );

  if (thaiVoices.length === 0) {
    return { voice: null, isKnownMale: false };
  }

  const maleVoice = thaiVoices.find((v) => MALE_VOICE_HINT.test(v.name));
  if (maleVoice) {
    return { voice: maleVoice, isKnownMale: true };
  }

  const neutralThaiVoice = thaiVoices.find((v) => !FEMALE_VOICE_HINT.test(v.name));
  if (neutralThaiVoice) {
    return { voice: neutralThaiVoice, isKnownMale: false };
  }

  return { voice: thaiVoices[0], isKnownMale: false };
}

export function warmUpThaiVoices(): void {
  if (!isVoiceAnnouncementSupported()) return;
  try {
    window.speechSynthesis.getVoices();
  } catch {
    // Ignore
  }
}

export function stopVoiceAnnouncement(): void {
  if (pendingSpeakTimer !== null) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  activeUtterance = null;
  if (!isVoiceAnnouncementSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cancellation quirks
  }
}

export function speakPaymentAnnouncement(method: PaymentMethod): void {
  if (!isVoiceAnnouncementSupported()) return;

  const text = PAYMENT_VOICE_SCRIPTS[method];
  if (!text) return;

  const synth = window.speechSynthesis;
  const wasSpeakingOrPending = synth.speaking || synth.pending;

  stopVoiceAnnouncement();

  const startUtterance = () => {
    try {
      const voices = synth.getVoices();
      const { voice, isKnownMale } = selectThaiVoice(voices);

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = voice?.lang || 'th-TH';
      if (voice) {
        utterance.voice = voice;
      }

      // Friendly, natural, slightly playful Thai male Grab-rider cadence
      utterance.pitch = isKnownMale ? 0.96 : 0.85;
      utterance.rate = isKnownMale ? 1.0 : 0.98;
      utterance.volume = 1.0;

      utterance.onend = () => {
        if (activeUtterance === utterance) {
          activeUtterance = null;
        }
      };
      utterance.onerror = () => {
        if (activeUtterance === utterance) {
          activeUtterance = null;
        }
      };

      activeUtterance = utterance;
      if (synth.paused) {
        synth.resume();
      }
      synth.speak(utterance);
    } catch {
      activeUtterance = null;
    }
  };

  if (wasSpeakingOrPending) {
    // Short delay prevents Chromium/Android from cancelling the newly queued utterance
    pendingSpeakTimer = setTimeout(() => {
      pendingSpeakTimer = null;
      startUtterance();
    }, 50);
  } else {
    startUtterance();
  }
}

if (isVoiceAnnouncementSupported()) {
  warmUpThaiVoices();
}
