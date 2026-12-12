'use client';

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/[♔♕♖♗♘♙♚♛♜♝♞♟]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stopCoachSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }

  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore speech synthesis errors on restricted browsers
  }
}

export function speakCoachText(text: string, language: 'en' | 'th'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }

  const cleaned = cleanSpeechText(text);
  if (!cleaned) {
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = language === 'th' ? 'th-TH' : 'en-US';
    utterance.rate = 1.05;

    const voices = window.speechSynthesis.getVoices();
    const targetPrefix = language === 'th' ? 'th' : 'en';
    const matchingVoice = voices.find((voice) =>
      voice.lang.toLowerCase().startsWith(targetPrefix),
    );
    if (matchingVoice) {
      utterance.voice = matchingVoice;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors when blocked by autoplay policy
  }
}
