export type KenBurnsPreset = 'zoom-in' | 'pan-left' | 'pan-right' | 'zoom-out';

export type StorySfxCue = 'none' | 'rupture' | 'tremor' | 'second_core';

export interface StorySlide {
  id: string;
  phase: 'prologue' | 'epilogue' | 'fallen';
  index: number;
  title: string;
  subtitle: string;
  imageUrl: string;
  audioUrl: string;
  kenBurns: KenBurnsPreset;
  fallbackDurationMs: number;
  sfxCue: StorySfxCue;
}

export interface StoryCreditCard {
  id: string;
  role: string;
  text: string;
  highlight?: boolean;
}

export const END_CREDITS_BG_IMAGE = 'assets/story/epilogue_08.webp';

export const PROLOGUE_SLIDES: readonly StorySlide[] = [
  {
    id: 'pro_01',
    phase: 'prologue',
    index: 1,
    title: '1452 · THE NORTHERN VALLEY',
    subtitle:
      'In 1452, the northern valley prospered. Iron and gold from the Ashenvein Mines made Ashenford a thriving frontier crossroads.',
    imageUrl: 'assets/story/prologue_01.webp',
    audioUrl: 'assets/audio/story/vo_pro_01.mp3',
    kenBurns: 'zoom-in',
    fallbackDurationMs: 8200,
    sfxCue: 'none',
  },
  {
    id: 'pro_02',
    phase: 'prologue',
    index: 2,
    title: '1453 · WAR FOR THE ASHENVEIN',
    subtitle:
      'Wealth invited ruin. Within a year, the Realm of Valen and the Korrish Empire marched north, bleeding the valley dry over the mines.',
    imageUrl: 'assets/story/prologue_02.webp',
    audioUrl: 'assets/audio/story/vo_pro_02.mp3',
    kenBurns: 'pan-right',
    fallbackDurationMs: 8200,
    sfxCue: 'none',
  },
  {
    id: 'pro_03',
    phase: 'prologue',
    index: 3,
    title: '1453–1457 · FOUR WINTERS OF MUD',
    subtitle:
      'Four winters of mud, siege, and slaughter followed. Treasuries emptied. Both banners broke against the same frozen ground.',
    imageUrl: 'assets/story/prologue_03.webp',
    audioUrl: 'assets/audio/story/vo_pro_03.mp3',
    kenBurns: 'pan-left',
    fallbackDurationMs: 8200,
    sfxCue: 'none',
  },
  {
    id: 'pro_04',
    phase: 'prologue',
    index: 4,
    title: '1457 · FORBIDDEN ALCHEMY',
    subtitle:
      'Desperate to end the stalemate, royal alchemists forged forbidden weapons, unstable Blight Cores brewed to break entire armies.',
    imageUrl: 'assets/story/prologue_04.webp',
    audioUrl: 'assets/audio/story/vo_pro_04.mp3',
    kenBurns: 'zoom-in',
    fallbackDurationMs: 8200,
    sfxCue: 'none',
  },
  {
    id: 'pro_05',
    phase: 'prologue',
    index: 5,
    title: '1457 · THE RUPTURE',
    subtitle:
      'They failed. A Core ruptured in the northern valley, tearing the earth open. Sappers blew the Broken Bridge to hold back the nightmare.',
    imageUrl: 'assets/story/prologue_05.webp',
    audioUrl: 'assets/audio/story/vo_pro_05.mp3',
    kenBurns: 'zoom-out',
    fallbackDurationMs: 8400,
    sfxCue: 'rupture',
  },
  {
    id: 'pro_06',
    phase: 'prologue',
    index: 6,
    title: 'THE HOLLOW TRUCE',
    subtitle:
      'Terrified by what they had woken, both crowns signed a hollow truce. Valen pulled its legions back to the heartland, leaving its own frontier town to rot.',
    imageUrl: 'assets/story/prologue_06.webp',
    audioUrl: 'assets/audio/story/vo_pro_06.mp3',
    kenBurns: 'pan-right',
    fallbackDurationMs: 8800,
    sfxCue: 'none',
  },
  {
    id: 'pro_07',
    phase: 'prologue',
    index: 7,
    title: 'THOSE WHO SWORE TO STAY',
    subtitle:
      'Most fled the ash. Yet a stubborn few, smiths, healers, and folk born to this soil, swore to stay until their dying breath.',
    imageUrl: 'assets/story/prologue_07.webp',
    audioUrl: 'assets/audio/story/vo_pro_07.mp3',
    kenBurns: 'pan-left',
    fallbackDurationMs: 8400,
    sfxCue: 'none',
  },
  {
    id: 'pro_08',
    phase: 'prologue',
    index: 8,
    title: 'THE LAST GARRISON',
    subtitle:
      "Captain Serra refused to abandon her only home. Backed by loyal watchmen, she spent the town's last silver hiring mercenaries to push north. None returned.",
    imageUrl: 'assets/story/prologue_08.webp',
    audioUrl: 'assets/audio/story/vo_pro_08.mp3',
    kenBurns: 'zoom-in',
    fallbackDurationMs: 9200,
    sfxCue: 'none',
  },
  {
    id: 'pro_09',
    phase: 'prologue',
    index: 9,
    title: '1464 · THE FINAL COIN',
    subtitle:
      "Now, seven years later, four sellswords answer the final coin at Ashenford's gate. The Blight creeps closer with every dawn. Can you save Ashenford from ruin?",
    imageUrl: 'assets/story/prologue_09.webp',
    audioUrl: 'assets/audio/story/vo_pro_09.mp3',
    kenBurns: 'zoom-out',
    fallbackDurationMs: 9400,
    sfxCue: 'none',
  },
];

export const EPILOGUE_SLIDES: readonly StorySlide[] = [
  {
    id: 'epi_01',
    phase: 'epilogue',
    index: 1,
    title: 'HOMEWARD',
    subtitle:
      "Battered and ash-stained, the company drags the northern Blight Core back through Ashenford's gate, met by Captain Serra's torches and the prayers of the living.",
    imageUrl: 'assets/story/epilogue_01.webp',
    audioUrl: 'assets/audio/story/vo_epi_01.mp3',
    kenBurns: 'zoom-in',
    fallbackDurationMs: 8600,
    sfxCue: 'none',
  },
  {
    id: 'epi_02',
    phase: 'epilogue',
    index: 2,
    title: 'THE SEALING',
    subtitle:
      'Bound in iron, quicklime, and stone, the Core is buried deep beneath the bastion. Its violet pulse dies... and the creeping mist recedes.',
    imageUrl: 'assets/story/epilogue_02.webp',
    audioUrl: 'assets/audio/story/vo_epi_02.mp3',
    kenBurns: 'pan-left',
    fallbackDurationMs: 8800,
    sfxCue: 'none',
  },
  {
    id: 'epi_03',
    phase: 'epilogue',
    index: 3,
    title: 'MONTHS LATER',
    subtitle:
      'Months pass. Before a single year turns, families who once fled the northern road begin returning, hauling timber, carts, and fragile hope.',
    imageUrl: 'assets/story/epilogue_03.webp',
    audioUrl: 'assets/audio/story/vo_epi_03.mp3',
    kenBurns: 'pan-right',
    fallbackDurationMs: 8600,
    sfxCue: 'none',
  },
  {
    id: 'epi_04',
    phase: 'epilogue',
    index: 4,
    title: 'ASHENFORD BREATHES',
    subtitle:
      "Garrick's forge roars once more. Roofs are mended; hearths are lit. For the first time in seven years, Ashenford dares to breathe.",
    imageUrl: 'assets/story/epilogue_04.webp',
    audioUrl: 'assets/audio/story/vo_epi_04.mp3',
    kenBurns: 'zoom-in',
    fallbackDurationMs: 8600,
    sfxCue: 'none',
  },
  {
    id: 'epi_05',
    phase: 'epilogue',
    index: 5,
    title: 'A QUIET NIGHT',
    subtitle:
      'Beside the courtyard fire, the sellswords finally set down blade and shield, believing their long march has ended.',
    imageUrl: 'assets/story/epilogue_05.webp',
    audioUrl: 'assets/audio/story/vo_epi_05.mp3',
    kenBurns: 'zoom-out',
    fallbackDurationMs: 7600,
    sfxCue: 'none',
  },
  {
    id: 'epi_06',
    phase: 'epilogue',
    index: 6,
    title: 'THE TREMOR',
    subtitle:
      'Then... the earth shudders. Conversations die. Every eye turns toward the eastern peaks beneath a bruising sky.',
    imageUrl: 'assets/story/epilogue_06.webp',
    audioUrl: 'assets/audio/story/vo_epi_06.mp3',
    kenBurns: 'pan-right',
    fallbackDurationMs: 8200,
    sfxCue: 'tremor',
  },
  {
    id: 'epi_07',
    phase: 'epilogue',
    index: 7,
    title: 'THE SECOND CORE',
    subtitle:
      'Beyond the mountains, a towering column of ash and violet fire tears the clouds. The northern Core was never the only weapon left behind.',
    imageUrl: 'assets/story/epilogue_07.webp',
    audioUrl: 'assets/audio/story/vo_epi_07.mp3',
    kenBurns: 'zoom-in',
    fallbackDurationMs: 8800,
    sfxCue: 'second_core',
  },
  {
    id: 'epi_08',
    phase: 'epilogue',
    index: 8,
    title: 'NO REST ON THE FRONTIER',
    subtitle:
      'Atop the battlements, the four sellswords turn east in grim silence, cleaver, bow, and lantern steady against the dusk. There is no rest on a dying frontier. When the dark rises again... can you survive it once more?',
    imageUrl: 'assets/story/epilogue_08.webp',
    audioUrl: 'assets/audio/story/vo_epi_08.mp3',
    kenBurns: 'zoom-out',
    fallbackDurationMs: 11200,
    sfxCue: 'none',
  },
];

export const FALLEN_SLIDE: StorySlide = {
  id: 'epi_fallen',
  phase: 'fallen',
  index: 1,
  title: 'ASHENFORD HAS FALLEN',
  subtitle:
    "The mist swallowed the stone walls before dawn. Ashenford's torches went out one by one, until only the Blight remained.",
  imageUrl: 'assets/story/epilogue_fallen.webp',
  audioUrl: 'assets/audio/story/vo_epi_fallen.mp3',
  kenBurns: 'zoom-in',
  fallbackDurationMs: 8200,
  sfxCue: 'none',
};

export const ALL_STORY_SLIDES: readonly StorySlide[] = [...PROLOGUE_SLIDES, ...EPILOGUE_SLIDES, FALLEN_SLIDE];

export const END_CREDITS_CARDS: readonly StoryCreditCard[] = [
  { id: 'title', role: 'Frontier Chronicles', text: 'BLIGHT & BURDEN', highlight: true },
  { id: 'creator', role: 'Design & Engineering', text: 'Created & Directed by Twinstead Labs (@twinsteadlabs)' },
  {
    id: 'engine',
    role: 'Technology & Craft',
    text: 'Engine & World: Three.js · Mixamo · AmbientCG · Poly Haven · Kenney · OpenGame',
  },
  {
    id: 'ccby',
    role: 'Woodland Foliage (CC-BY 4.0)',
    text: '3D Foliage Attribution (CC-BY 4.0): "Realistic Trees Collection" by Jungle Jim · "Coniferous Forest Assets Pack" by Dari (Sketchfab)',
  },
  { id: 'flora', role: 'Biome Flora (MIT)', text: 'Biome Flora (MIT): TreeGen Studio' },
  { id: 'voice', role: 'Narration & Voices', text: 'Voice Narration & Character Voices: ElevenLabs' },
];

export const END_CREDITS_TBC_TEXT = 'To be continued...';
