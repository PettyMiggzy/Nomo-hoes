// User-authored generation prompts may describe adult content, real people,
// or fictional scenes. We only block when the prompt names an explicit age
// UNDER 18. Descriptive words (teen, young, schoolgirl, loli, childlike) pass,
// because the site's characters are all adults.
const underageAge =
  /\b(?:age(?:d)?\s*)?(?:[0-9]|1[0-7])\s*(?:years?\s*old|y\/?o|yo)\b/i;
const underageWord =
  /\b(?:under\s*18|underage|minor|pre[- ]?teen|toddler|infant|loli|shota)\b/i;

export function creatorPromptError(text: string): string | null {
  if (!text.trim()) return "Enter a prompt.";
  const normalized = text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[_\u2013\u2014]/g, " ");
  // Only block on an explicit sub-18 age, or an unambiguous minor word.
  if (underageAge.test(normalized) || underageWord.test(normalized)) {
    return "Generation prompts must depict adults. Prompts involving children or minors are blocked.";
  }
  return null;
}
