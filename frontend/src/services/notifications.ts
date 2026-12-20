export type NotificationSound = "new-order" | "ready" | "status";

let audioContext: AudioContext | null = null;

export function playNotificationSound(kind: NotificationSound): void {
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    audioContext ??= new window.AudioContext();
    void audioContext.resume();
    const tones = kind === "ready" ? [660, 880] : kind === "new-order" ? [520, 680] : [440];
    const start = audioContext.currentTime;
    tones.forEach((frequency, index) => {
      const oscillator = audioContext!.createOscillator();
      const gain = audioContext!.createGain();
      const at = start + index * 0.12;
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.08, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
      oscillator.connect(gain);
      gain.connect(audioContext!.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.11);
    });
  } catch {
    // Browser autoplay restrictions may block optional notification audio.
  }
}

function enableAudio() {
  if (!window.AudioContext) return;
  audioContext ??= new window.AudioContext();
  void audioContext.resume().catch(() => {});
}
window.addEventListener("pointerdown", enableAudio, { once: true });
window.addEventListener("keydown", enableAudio, { once: true });

export function speakOrder(message: string, lang: string) {
  if (!("speechSynthesis" in window)) return;
  const speech = new SpeechSynthesisUtterance(message);
  speech.lang = lang === "ar" ? "ar-SA" : "en-US";
  window.speechSynthesis.speak(speech);
}
