// These checks apply to every user-authored generation prompt, including the
// existing image endpoint. The provider can apply additional moderation.
const forbidden = [
  /\b(?:child|kid|toddler|baby|infant|minor|underage|preteen|teen(?:ager)?|schoolgirl|schoolboy|loli|shota|young[- ]looking)\b/i,
  /\b(?:age(?:d)?\s*(?:[0-9]|1[0-7])|(?:[0-9]|1[0-7])\s*(?:years?\s*old|y\/?o|yo))\b/i,
  /\b(?:real[- ]life|real person|actual person|celebrity|famous person|public figure|politician|influencer|lookalike|deepfake|impersonat(?:e|ion)|face swap)\b/i,
  /\b(?:non[- ]consensual|without consent|against (?:her|his|their) will|forced sex|rape|sexual assault|coerc(?:e|ion)|drugged|unconscious|asleep|passed out|resist(?:s|ing)?|unwilling)\b/i,
];

export function creatorPromptError(text: string): string | null {
  if (!text.trim()) return "Enter a prompt.";
  if (forbidden.some((pattern) => pattern.test(text))) {
    return "Only consenting fictional adults are allowed. Prompts involving minors, real people or non-consent are blocked.";
  }
  return null;
}
