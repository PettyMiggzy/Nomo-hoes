export function voiceText(text: string): string {
  return text
    .replace(/\*[^*]*\*/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\.{4,}/g, "...")
    .replace(/\s*([,;:!?])\s*/g, "$1 ")
    .replace(/([.!?])([A-Z])/g, "$1 $2")
    .trim()
    .slice(0, 4096);
}

export function voiceDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return "—:——";
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
