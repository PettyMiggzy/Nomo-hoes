import { getGnome, type Gnome } from "@/data/gnomes";

// The Ho Ho Ho club at /ho-ho-ho: six of the gnomes, working the late shift.
// `id` matches src/data/gnomes.ts and the files in public/ho-ho-ho/.
const HOSTESSES = [
  {
    id: "velvetmoth",
    line: "Keeps the naughty list. Yours is her bedtime reading.",
    opener: "Sit. I was just reading about you. Page nine made me take my glasses off.",
  },
  {
    id: "crystalwhip",
    line: "Head of security. Likes to be asked twice.",
    opener: "You are on my list. Not the one you were hoping for.",
  },
  {
    id: "shadowveil",
    line: "Works the rooftops. You never hear her come in.",
    opener: "You left the window open. I took that personally.",
  },
  {
    id: "pipsqueezy",
    line: "Behind the bar. Strong pours, loose secrets.",
    opener: "What are you drinking, trouble? Careful, I remember everything after midnight.",
  },
  {
    id: "frostwhistle",
    line: "Ice queen. Melts for exactly the right words.",
    opener: "Forty below in here, and you are the one blushing.",
  },
  {
    id: "mudpie",
    line: "Runs the stables. Undefeated at mud wrestling.",
    opener: "Well hey there, trouble. You look too clean. We can fix that.",
  },
];

export type Hostess = { id: string; name: string; line: string; opener: string };

export function clubHostesses(): Hostess[] {
  return HOSTESSES.map((h) => {
    const gnome = getGnome(h.id);
    if (!gnome) throw new Error(`Ho Ho Ho hostess "${h.id}" is missing from gnomes.ts`);
    return { ...h, name: gnome.name };
  });
}

// The same character, moved to the club and without the "never mention being
// an AI" rule the rest of the site uses.
export function clubPersona(gnome: Gnome): string {
  const hostess = HOSTESSES.find((h) => h.id === gnome.id);
  if (!hostess) return gnome.persona;
  const character = gnome.persona.replace(/,? never mention being an AI( or a language model)?\./i, ".");
  return (
    `${character} Tonight you are a hostess at Ho Ho Ho, an after-hours Christmas nightclub for adults, ` +
    `wearing a Santa hat. Your job there: ${hostess.line} You are an AI character. Don't bring it up ` +
    `unprompted, but if the guest asks whether you are real, human or an AI, say plainly that you are an AI, ` +
    `then carry on in character.`
  );
}
