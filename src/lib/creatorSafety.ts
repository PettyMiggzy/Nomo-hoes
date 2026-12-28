// User-authored generation prompts may describe adult content, real people,
// or fictional scenes. Block prompts that ask for a minor or childlike subject.
const minorTerms = [
  /\b(?:child(?:ren)?|kid(?:s)?|toddler|baby|bab(?:y|ies)|infant|minor|underage|under\s*18|pre[- ]?teen|teen(?:ager)?|adolescent|schoolgirl|schoolboy|high[- ]school|middle[- ]school|elementary[- ]school|loli|shota|childlike|young[- ]looking)\b/i,
  /\b(?:age(?:d)?\s*(?:[0-9]|1[0-7])|(?:[0-9]|1[0-7])\s*(?:years?\s*old|y\/?o|yo))\b/i,
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[-\s]+(?:years?[-\s]+old|y\/?o)\b/i,
];

export function creatorPromptError(text: string): string | null {
  if (!text.trim()) return "Enter a prompt.";
  const normalized = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[_\u2013\u2014]/g, " ");
  if (minorTerms.some((pattern) => pattern.test(normalized))) {
    return "Generation prompts must depict adults. Prompts involving children or minors are blocked.";
  }
  return null;
}
