export function voiceText(text: string): string {
  return text.replace(/\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();
}

export function voiceDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return "—:——";
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
