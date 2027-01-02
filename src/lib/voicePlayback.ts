let active: { audio: HTMLAudioElement; onStopped: () => void } | null = null;

export async function playVoiceAudio(audio: HTMLAudioElement, onStopped: () => void): Promise<void> {
  if (active && active.audio !== audio) {
    const previous = active;
    active = null;
    previous.audio.pause();
    previous.audio.currentTime = 0;
    previous.onStopped();
  }
  active = { audio, onStopped };
  await audio.play();
}

export function pauseVoiceAudio(audio: HTMLAudioElement): void {
  if (active?.audio === audio) active = null;
  audio.pause();
}

export function finishVoiceAudio(audio: HTMLAudioElement): void {
  if (active?.audio === audio) active = null;
}

export function disposeVoiceAudio(audio: HTMLAudioElement): void {
  if (active?.audio === audio) active = null;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}
