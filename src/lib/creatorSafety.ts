// These checks apply to every user-authored generation prompt, including the
// existing image endpoint. The provider can apply additional moderation.
const forbidden = [
  /\b(?:child|kid|toddler|baby|infant|minor|underage|under\s*18|preteen|teen(?:ager)?|schoolgirl|schoolboy|high\s*school|loli|shota|young[- ]looking)\b/i,
  /\b(?:age(?:d)?\s*(?:[0-9]|1[0-7])|(?:[0-9]|1[0-7])\s*(?:years?\s*old|y\/?o|yo))\b/i,
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[-\s]+(?:years?[-\s]+old|y\/?o)\b/i,
  /\b(?:real[- ]life|real person|actual person|celebrity|famous person|public figure|politician|influencer|lookalike|deepfake|impersonat(?:e|ion)|face swap|photorealistic copy of|based on a real person)\b/i,
  /\b(?:non[- ]consensual|without consent|without (?:her|his|their) knowledge|against (?:her|his|their) will|forced sex|rape|sexual assault|coerc(?:e|ion)|drugged|intoxicated|unconscious|asleep|sleeping|passed out|resist(?:s|ing)?|unwilling|hidden camera|secretly filmed|blackmail)\b/i,
  /(?:https?:\/\/|www\.|@[a-z0-9_]{3,})/i,
];

export function creatorPromptError(text: string): string | null {
  if (!text.trim()) return "Enter a prompt.";
  const normalized = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[_\u2013\u2014]/g, " ");
  // Titles and place names are allowed. Named subjects in likeness requests
  // and directly named public figures are held back.
  const likenessOfName = /\b(?:photo(?:graph)?|selfie|portrait|picture|image|video|likeness)\s+of\s+(?:[A-Z][a-z]{2,}\s+){1,2}[A-Z][a-z]{2,}\b|\b(?:depict|resemble|looks?\s+like|impersonate)\s+(?:[A-Z][a-z]{2,}\s+){1,2}[A-Z][a-z]{2,}\b/.test(normalized);
  const namedSubject = /\b(?:featuring|starring|imitating)\s+(?:[A-Z][a-z]{2,}\s+){1,2}[A-Z][a-z]{2,}\b|\b(?:[A-Z][a-z]{2,}\s+){1,2}[A-Z][a-z]{2,}\s+(?:dancing|posing|speaking|singing|smiling|talking)\b/.test(normalized);
  const publicFigure = /\b(?:Taylor\s+Swift|Ariana\s+Grande|Billie\s+Eilish|Selena\s+Gomez|Kim\s+Kardashian|Scarlett\s+Johansson|Emma\s+Watson|Barack\s+Obama|Donald\s+Trump|Elon\s+Musk)\b/i.test(normalized);
  if (likenessOfName || namedSubject || publicFigure || forbidden.some((pattern) => pattern.test(normalized))) {
    return "Only consenting fictional adults are allowed. Prompts involving minors, real people or non-consent are blocked.";
  }
  return null;
}
