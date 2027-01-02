// User-authored generation prompts may describe adult content, real people,
// or fictional scenes. We only block when the prompt names an explicit age
// UNDER 18, or an unambiguous minor/school term. Generic descriptive words
// that read as adult (adult, woman, portrait, lighting) pass untouched.
const underageAge =
  /\b(?:age(?:d)?\s*)?(?:[0-9]|1[0-7])\s*(?:years?\s*old|y\/?o|yo)\b/i;
const underageSpelled =
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[-\s]+(?:years?[-\s]+old|y\/?o)\b/i;
const underageWord =
  /\b(?:under\s*18|underage|minor|child|children|kid|kids|baby|infant|toddler|pre[- ]?teen|high[- ]?school|middle[- ]?school|elementary[- ]?school|loli|shota|childlike)\b/i;

export function creatorPromptError(text: string): string | null {
  if (!text.trim()) return "Enter a prompt.";
  const normalized = text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[_\u2013\u2014]/g, " ");
  if (underageAge.test(normalized) || underageSpelled.test(normalized) || underageWord.test(normalized)) {
    return "Generation prompts must depict adults. Prompts involving children or minors are blocked.";
  }
  return null;
}
