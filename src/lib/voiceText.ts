export function voiceText(text: string): string {
  return text
    // Strip stage directions before phonemization; the chat text stays intact.
    .replace(/\*{1,2}[^*\n]+\*{1,2}|_[^_\n]+_|\[[^\]\n]{1,120}\]/g, " ")
    .replace(/\((?:laughs?|giggles?|sighs?|smiles?|winks?|whispers?|gasps?|moans?|leans?|nods?|blushes?|pauses?|chuckles?)[^()\n]*\)/gi, " ")
    .replace(/(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\uFE0F|\u200D|\u20E3)/gu, "")
    // Long written sounds can become spelled-out letters in Kokoro. Use
    // short, conventional interjections and let punctuation supply the pause.
    .replace(/\bhm{3,}\b/gi, "Hmm")
    .replace(/\bm{4,}\b/gi, "Mmm")
    .replace(/\boh{3,}\b/gi, "Oh")
    .replace(/\bah{3,}\b/gi, "Ah")
    .replace(/\s+/g, " ")
    .replace(/\.{4,}/g, "...")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,;:!?])(?=\S)/g, "$1 ")
    .replace(/([.!?])(?=[A-Z])/g, "$1 ")
    .trim()
    .slice(0, 4096);
}

export function voiceDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return "—:——";
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
