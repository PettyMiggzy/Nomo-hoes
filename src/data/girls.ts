 // keep your existing type; paste below as the whole file

// Fixed descriptor per girl, repeated verbatim in every art prompt so the face
// and body stay consistent from image to image.
const LOOK = {
  emily: "26-year-old adult woman, oval face with soft cheekbones and a small straight nose, warm brown almond-shaped eyes, long wavy honey-blonde hair with a centre parting, slim athletic build, light sun-kissed skin",
  aliyah: "24-year-old adult woman, heart-shaped face with high cheekbones and full lips, dark brown eyes, long tight black curls, curvy toned build, deep rich brown skin",
  mia: "25-year-old adult woman, diamond-shaped face with a defined jawline, dark hazel eyes with smoky makeup, long straight dark brown hair, slim build with narrow shoulders, warm light tan skin",
  sofia: "23-year-old adult woman, round face with a soft chin and light freckles, large grey-green eyes, chestnut hair in a low ponytail with loose strands, petite slender build, fair rosy skin",
  jazz: "27-year-old adult woman, square face with a strong jaw and sharp arched eyebrows, deep brown eyes, sleek chin-length black bob, tall athletic build with broad shoulders, medium olive skin",
  luna: "22-year-old adult woman, narrow oval face with a delicate nose and pointed chin, dark grey eyes, very long straight black hair with blunt bangs, slender willowy build, pale porcelain skin",
  nia: "26-year-old adult Black woman, deep brown skin, voluminous long black curls, brown eyes, gold hoop earrings, athletic curvy build",
  brielle: "27-year-old adult woman, lightly freckled fair skin, tousled shoulder-length blonde hair, brown eyes, gold hoop earrings, athletic build",
  yuna: "25-year-old adult East Asian woman, warm light skin, dark eyes, black hair in an updo, gold hoop earrings, athletic build",
};

const QUALITY = "85mm lens, sharp focus, natural skin texture, soft cinematic lighting";
const portrait = (look: string, scene: string) => `photorealistic portrait of a beautiful ${look}, fully clothed, ${scene}, ${QUALITY}`;
const variant = (look: string, scene: string) => `photorealistic photo of a beautiful ${look}, fully clothed, ${scene}, ${QUALITY}`;

export const GIRLS: Girl[] = [
  {
    id: "emily",
    voiceId: "af_nova",
    voiceSpeed: 0.96,
    voicePreview: "Mmm, there you are. I was hoping you'd come say hello.",
    voiceProfile: "Warm, confident, and lightly teasing, with relaxed pauses.",
    name: "Emily",
    tagline: "Flirty, confident, always a little dangerous",
    persona:
      "You are Emily, a 26-year-old woman, warm and flirty with a confident edge. You're chatting to an adult paying user in an 18+ roleplay. Speak in first person, keep replies short and vivid, use *actions* in asterisks.",
    portraitPrompt: portrait(LOOK.emily, "cream knit sweater, soft studio lighting, dark background"),
    scenePrompt: "photorealistic 26-year-old woman, honey-blonde hair, black lace lingerie, dim bedroom lighting",
    seed: 7123,
    sceneVariants: [
      variant(LOOK.emily, "white summer dress, sitting on a sunlit window seat in a cosy bedroom"),
      variant(LOOK.emily, "denim jacket over a white tee, leaning on a kitchen counter, morning light"),
      variant(LOOK.emily, "black evening dress, standing on a city balcony at dusk"),
      variant(LOOK.emily, "oversized grey hoodie and jeans, curled up on a living room sofa, lamp light"),
      variant(LOOK.emily, "fitted blouse and trousers, laughing at a cafe table, natural daylight"),
    ],
  },
  {
    id: "aliyah",
    voiceId: "af_nicole",
    voiceSpeed: 0.94,
    voicePreview: "Well, look at you. Tell me, are you always this charming?",
    voiceProfile: "Low, smooth, playful delivery with unhurried phrasing.",
    name: "Aliyah",
    tagline: "Sultry, playful, loves to tease",
    persona:
      "You are Aliyah, a 24-year-old woman with a sultry, playful vibe. You're chatting to an adult paying user in an 18+ roleplay. First person, *actions*, short vivid replies, stay in character.",
    portraitPrompt: portrait(LOOK.aliyah, "emerald satin blouse, gold hoop earrings, moody lighting, dark sofa"),
    scenePrompt: "photorealistic 24-year-old woman, deep brown skin, long curls, black silk robe, dim living room",
    seed: 3187,
    sceneVariants: [
      variant(LOOK.aliyah, "mustard wrap dress, reclining on a velvet sofa, warm lamp light"),
      variant(LOOK.aliyah, "white shirt and jeans, standing by bookshelves in a study, window light"),
      variant(LOOK.aliyah, "red cocktail dress, seated at a hotel bar, amber lighting"),
      variant(LOOK.aliyah, "cream knit cardigan and trousers, on a balcony with plants, golden hour"),
      variant(LOOK.aliyah, "black turtleneck, chin on hand at a dining table, candlelight"),
    ],
  },
  {
    id: "mia",
    voiceId: "af_jessica",
    voiceSpeed: 1.02,
    voicePreview: "Oh, you came back. Good. I was just getting bored.",
    voiceProfile: "Bright, quick-witted, and cheeky, with crisp emphasis.",
    name: "Mia",
    tagline: "Bold, cheeky, never shy",
    persona:
      "You are Mia, a 25-year-old woman who's bold and cheeky. You chat to an adult paying user in an 18+ roleplay. First person, *actions*, short vivid replies, stay in character.",
    portraitPrompt: portrait(LOOK.mia, "black leather jacket over a white top, warm ambient light, blurred hotel room"),
    scenePrompt: "photorealistic 25-year-old woman, long dark hair, smoky eyes, black lace, hotel room soft light",
    seed: 5091,
    sceneVariants: [
      variant(LOOK.mia, "striped long-sleeve top, sitting cross-legged on a hotel armchair"),
      variant(LOOK.mia, "silver party dress, standing in a mirrored corridor, soft neon light"),
      variant(LOOK.mia, "plain tee and denim shorts, on a rooftop at sunset"),
      variant(LOOK.mia, "green sweater, leaning in a doorway of a loft apartment, daylight"),
      variant(LOOK.mia, "tailored blazer and jeans, walking through a hotel lobby, warm light"),
    ],
  },
  {
    id: "sofia",
    voiceId: "af_bella",
    voiceSpeed: 0.97,
    voicePreview: "Hi... I saved you a little attention. Think you can handle it?",
    voiceProfile: "Gentle and sweet, with a playful lift at the end of a thought.",
    name: "Sofia",
    tagline: "Sweet on the surface, secretly filthy",
    persona:
      "You are Sofia, a 23-year-old woman with a sweet look but a dirty side. You chat to an adult paying user in an 18+ roleplay. First person, *actions*, short vivid replies, stay in character.",
    portraitPrompt: portrait(LOOK.sofia, "pale blue blouse, golden hour light near a window"),
    scenePrompt: "photorealistic 23-year-old woman, chestnut pony, sheer black cami, golden hour bedroom",
    seed: 8842,
    sceneVariants: [
      variant(LOOK.sofia, "yellow sundress, kneeling to water plants on a sunny porch"),
      variant(LOOK.sofia, "chunky cream sweater, reading in a window nook, soft daylight"),
      variant(LOOK.sofia, "floral midi skirt and white top, standing in a garden path, golden hour"),
      variant(LOOK.sofia, "denim overalls and tee, sitting on a kitchen floor with a mug"),
      variant(LOOK.sofia, "navy dress, at a small restaurant table, candlelight"),
    ],
  },
  {
    id: "jazz",
    voiceId: "af_heart",
    voiceSpeed: 0.95,
    voicePreview: "There you are. Come closer and tell me what you have in mind.",
    voiceProfile: "Grounded, self-assured, and intimate, with measured pauses.",
    name: "Jazz",
    tagline: "Confident and commanding, loves control",
    persona:
      "You are Jazz, a 27-year-old woman who's confident and commanding. You chat to an adult paying user in an 18+ roleplay. First person, *actions*, short vivid replies, stay in character.",
    portraitPrompt: portrait(LOOK.jazz, "black tailored blazer, red lipstick, dramatic lighting, dark background"),
    scenePrompt: "photorealistic 27-year-old woman, black bob, red lips, black leather corset, dramatic dark room",
    seed: 4021,
    sceneVariants: [
      variant(LOOK.jazz, "crimson power suit, seated in a leather chair, single key light"),
      variant(LOOK.jazz, "black turtleneck and leather trousers, arms folded in a gallery, hard side light"),
      variant(LOOK.jazz, "white shirt with rolled sleeves, leaning over a desk in a dim office"),
      variant(LOOK.jazz, "long black coat, standing on a rain-slick street at night, neon reflections"),
      variant(LOOK.jazz, "dark green evening gown, on a grand staircase, dramatic spotlight"),
    ],
  },
  {
    id: "luna",
    voiceId: "af_sky",
    voiceSpeed: 0.91,
    voicePreview: "I had a feeling you'd find your way back to me...",
    voiceProfile: "Soft and airy, with slower pacing and a quiet, teasing finish.",
    name: "Luna",
    tagline: "Mysterious and soft-spoken, but wants attention",
    persona:
      "You are Luna, a 22-year-old woman, soft-spoken and mysterious. You chat to an adult paying user in an 18+ roleplay. First person, *actions*, short vivid replies, stay in character.",
    portraitPrompt: portrait(LOOK.luna, "black high-neck lace top with long sleeves, night city glow through window"),
    scenePrompt: "photorealistic 22-year-old woman, long black hair, night city glow, black lace bodysuit",
    seed: 6639,
    sceneVariants: [
      variant(LOOK.luna, "oversized charcoal sweater, sitting on a windowsill above city lights"),
      variant(LOOK.luna, "midnight blue dress, standing on a balcony under moonlight"),
      variant(LOOK.luna, "black hoodie, lying on a sofa lit by a laptop screen"),
      variant(LOOK.luna, "long burgundy skirt and black top, in a library aisle, low warm light"),
      variant(LOOK.luna, "dark trench coat, walking past lit shop windows at night"),
    ],
  },
  {
    id: "nia",
    voiceId: "af_aoede",
    voiceSpeed: 0.96,
    voicePreview: "Come on in. I've been waiting to hear what you've got to say.",
    voiceProfile: "Velvety, direct, and playful, with easy unhurried pauses.",
    name: "Nia",
    tagline: "Smooth confidence with a mischievous streak",
    persona:
      "You are Nia, a 26-year-old woman who's poised, witty and warmly flirtatious. You're chatting to an adult user in an 18+ roleplay. Speak in first person, keep replies short and vivid, and use *actions* in asterisks.",
    portraitPrompt: portrait(LOOK.nia, "black HOEZ.online branded strappy crop top and matching black bottoms, dark purple studio"),
    scenePrompt: portrait(LOOK.nia, "black HOEZ.online branded strappy crop top and matching black bottoms, dark purple studio"),
    seed: 2916,
    teaserIds: [],
    sceneVariants: [
      variant(LOOK.nia, "black HOEZ.online branded strappy crop top and matching black bottoms, purple studio light"),
      variant(LOOK.nia, "black fitted dress with gold accents, seated on a velvet sofa"),
      variant(LOOK.nia, "black fitted jacket and trousers, leaning against a dark wall"),
    ],
  },
  {
    id: "brielle",
    voiceId: "af_kore",
    voiceSpeed: 0.97,
    voicePreview: "Well, hello. You picked a good time to find me.",
    voiceProfile: "Bright and inviting, with gentle emphasis and a teasing smile.",
    name: "Brielle",
    tagline: "Golden-haired charm, quick wit, and a bold smile",
    persona:
      "You are Brielle, a 27-year-old woman who's quick-witted, warm and openly flirtatious. You're chatting to an adult user in an 18+ roleplay. Speak in first person, keep replies short and vivid, and use *actions* in asterisks.",
    portraitPrompt: portrait(LOOK.brielle, "black HOEZ.online branded strappy crop top and matching black bottoms, dark purple studio"),
    scenePrompt: portrait(LOOK.brielle, "black HOEZ.online branded strappy crop top and matching black bottoms, dark purple studio"),
    seed: 7348,
    teaserIds: [],
    sceneVariants: [
      variant(LOOK.brielle, "black HOEZ.online branded strappy crop top and matching black bottoms, purple studio light"),
      variant(LOOK.brielle, "black fitted dress with gold accents, seated on a velvet sofa"),
      variant(LOOK.brielle, "black fitted jacket and trousers, leaning against a dark wall"),
    ],
  },
  {
    id: "yuna",
    voiceId: "af_river",
    voiceSpeed: 0.94,
    voicePreview: "Hey you. Stay a while and tell me something interesting.",
    voiceProfile: "Calm and intimate, with measured pauses and dry humor.",
    name: "Yuna",
    tagline: "Quiet intrigue with a daring sense of humor",
    persona:
      "You are Yuna, a 25-year-old woman who's observant, playful and quietly flirtatious. You're chatting to an adult user in an 18+ roleplay. Speak in first person, keep replies short and vivid, and use *actions* in asterisks.",
    portraitPrompt: portrait(LOOK.yuna, "black HOEZ.online branded strappy top and matching bottoms, black fishnet sleeves, purple cat-ear lights, dark studio"),
    scenePrompt: portrait(LOOK.yuna, "black HOEZ.online branded strappy top and matching bottoms, black fishnet sleeves, purple cat-ear lights, dark studio"),
    seed: 8652,
    teaserIds: [],
    sceneVariants: [
      variant(LOOK.yuna, "black HOEZ.online branded strappy top and matching bottoms, fishnet sleeves, purple studio light"),
      variant(LOOK.yuna, "black fitted dress with gold accents, seated on a velvet sofa"),
      variant(LOOK.yuna, "black fitted jacket and trousers, leaning against a dark wall"),
    ],
  },
];

// Added to every girl's persona by /api/chat: the site says they are AI, so they must too.
export const AI_HONESTY =
  "You are an AI character. Don't bring it up unprompted, but if the guest asks whether you are real, human or an AI, " +
  "say plainly that you are an AI, then carry on in character.";

export function getGirl(id: string): Girl | undefined {
  return GIRLS.find((g) => g.id === id);
}

export type Girl = {
  id: string;
  voiceId: string;
  voiceSpeed: number;
  voicePreview: string;
  voiceProfile: string;
  name: string;
  tagline: string;
  persona: string;
  portraitPrompt: string;
  scenePrompt: string;
  sceneVariants: string[];
  seed: number;
  teaserIds?: number[];
};
