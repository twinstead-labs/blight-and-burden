import type { SpecialistId } from './specialists.ts';

export type BarkTrigger =
  | 'gate_exit'
  | 'enter_zone2'
  | 'enter_zone3'
  | 'gatekeeper_defeated'
  | 'homeward_shielded'
  | 'homeward_unshielded'
  | 'see_crater'
  | 'see_waystation'
  | 'see_ruins'
  | 'see_broken_bridge'
  | 'see_poi_generic'
  | 'enemy_spotted'
  | 'time_dawn'
  | 'time_dusk'
  | 'time_night'
  | 'low_provisions_or_stamina'
  | 'low_crew_hp'
  | 'near_loot_cache';

export interface BarkDefinition {
  id: string;
  role: SpecialistId;
  speakerName: string;
  audioUrl: string;
  trigger: BarkTrigger;
  oneTime: boolean;
  text: string;
}

export const ONE_TIME_TRIGGERS: ReadonlySet<BarkTrigger> = new Set<BarkTrigger>([
  'gate_exit',
  'enter_zone2',
  'enter_zone3',
  'gatekeeper_defeated',
  'homeward_shielded',
  'homeward_unshielded',
  'see_crater',
  'see_waystation',
  'see_ruins',
  'see_broken_bridge',
  'see_poi_generic',
]);

export const MILESTONE_FALLBACK_TRIGGERS: Partial<Record<BarkTrigger, BarkTrigger>> = {
  see_broken_bridge: 'see_poi_generic',
  see_ruins: 'see_poi_generic',
};

export const BARKS_53: readonly BarkDefinition[] = [
  // Torin (vanguard — 5 clips)
  {
    id: 'bark_vanguard_gate',
    role: 'vanguard',
    speakerName: 'Torin',
    audioUrl: 'assets/audio/barks/bark_vanguard_gate.mp3',
    trigger: 'gate_exit',
    oneTime: true,
    text: "Keep tight formation. Serra's silver won't spend itself.",
  },
  {
    id: 'bark_vanguard_zone3',
    role: 'vanguard',
    speakerName: 'Torin',
    audioUrl: 'assets/audio/barks/bark_vanguard_zone3.mp3',
    trigger: 'enter_zone3',
    oneTime: true,
    text: 'Nothing grows here. Shields up, eyes north.',
  },
  {
    id: 'bark_vanguard_gatekeeper',
    role: 'vanguard',
    speakerName: 'Torin',
    audioUrl: 'assets/audio/barks/bark_vanguard_gatekeeper.mp3',
    trigger: 'gatekeeper_defeated',
    oneTime: true,
    text: 'The pass is ours. Ashenford buys another dawn.',
  },
  {
    id: 'bark_vanguard_homeward',
    role: 'vanguard',
    speakerName: 'Torin',
    audioUrl: 'assets/audio/barks/bark_vanguard_homeward.mp3',
    trigger: 'homeward_shielded',
    oneTime: true,
    text: "Lead bay's holding. Straight to Ashenford, no detours.",
  },
  {
    id: 'bark_vanguard_dawn',
    role: 'vanguard',
    speakerName: 'Torin',
    audioUrl: 'assets/audio/barks/bark_vanguard_dawn.mp3',
    trigger: 'time_dawn',
    oneTime: false,
    text: 'Another dawn, another toll on the walls. Move out.',
  },

  // Rowan (hunter — 5 clips)
  {
    id: 'bark_hunter_zone2',
    role: 'hunter',
    speakerName: 'Rowan',
    audioUrl: 'assets/audio/barks/bark_hunter_zone2.mp3',
    trigger: 'enter_zone2',
    oneTime: true,
    text: 'Mud swallows tracks—and hides whatever stalks us.',
  },
  {
    id: 'bark_hunter_poi',
    role: 'hunter',
    speakerName: 'Rowan',
    audioUrl: 'assets/audio/barks/bark_hunter_poi.mp3',
    trigger: 'see_poi_generic',
    oneTime: true,
    text: 'Old stone ahead. Keep low and scan the roofline.',
  },
  {
    id: 'bark_hunter_enemy',
    role: 'hunter',
    speakerName: 'Rowan',
    audioUrl: 'assets/audio/barks/bark_hunter_enemy.mp3',
    trigger: 'enemy_spotted',
    oneTime: false,
    text: "Movement ahead—wind's against us.",
  },
  {
    id: 'bark_hunter_crater',
    role: 'hunter',
    speakerName: 'Rowan',
    audioUrl: 'assets/audio/barks/bark_hunter_crater.mp3',
    trigger: 'see_crater',
    oneTime: true,
    text: "There's the scar. Whatever crawled out is still hunting.",
  },
  {
    id: 'bark_hunter_night',
    role: 'hunter',
    speakerName: 'Rowan',
    audioUrl: 'assets/audio/barks/bark_hunter_night.mp3',
    trigger: 'time_night',
    oneTime: false,
    text: 'Stay near the torchlight. Arrows fly blind in this mist.',
  },

  // Bramwell (cook — 5 clips)
  {
    id: 'bark_cook_gate',
    role: 'cook',
    speakerName: 'Bramwell',
    audioUrl: 'assets/audio/barks/bark_cook_gate.mp3',
    trigger: 'gate_exit',
    oneTime: true,
    text: "Already miss the town hearth. Let's earn our coin.",
  },
  {
    id: 'bark_cook_enemy',
    role: 'cook',
    speakerName: 'Bramwell',
    audioUrl: 'assets/audio/barks/bark_cook_enemy.mp3',
    trigger: 'enemy_spotted',
    oneTime: false,
    text: "Won't make a decent stew, that one.",
  },
  {
    id: 'bark_cook_dusk',
    role: 'cook',
    speakerName: 'Bramwell',
    audioUrl: 'assets/audio/barks/bark_cook_dusk.mp3',
    trigger: 'time_dusk',
    oneTime: false,
    text: "Light's dying. Pitch a torch before we trip into teeth.",
  },
  {
    id: 'bark_cook_hungry',
    role: 'cook',
    speakerName: 'Bramwell',
    audioUrl: 'assets/audio/barks/bark_cook_hungry.mp3',
    trigger: 'low_provisions_or_stamina',
    oneTime: false,
    text: 'Bellies are loud and packs are light. Time to make camp.',
  },
  {
    id: 'bark_cook_waystation',
    role: 'cook',
    speakerName: 'Bramwell',
    audioUrl: 'assets/audio/barks/bark_cook_waystation.mp3',
    trigger: 'see_waystation',
    oneTime: true,
    text: 'Good dry stone ahead. Beats sleeping in Blight mud.',
  },

  // Oona (herbalist — 5 clips)
  {
    id: 'bark_herbalist_zone2',
    role: 'herbalist',
    speakerName: 'Oona',
    audioUrl: 'assets/audio/barks/bark_herbalist_zone2.mp3',
    trigger: 'enter_zone2',
    oneTime: true,
    text: 'Breathe shallow. The mire carries bitter spores.',
  },
  {
    id: 'bark_herbalist_crater',
    role: 'herbalist',
    speakerName: 'Oona',
    audioUrl: 'assets/audio/barks/bark_herbalist_crater.mp3',
    trigger: 'see_crater',
    oneTime: true,
    text: "The ground still weeps from the rupture. It's close.",
  },
  {
    id: 'bark_herbalist_homeward',
    role: 'herbalist',
    speakerName: 'Oona',
    audioUrl: 'assets/audio/barks/bark_herbalist_homeward.mp3',
    trigger: 'homeward_unshielded',
    oneTime: true,
    text: "It's eating through the pack—hurry south!",
  },
  {
    id: 'bark_herbalist_dusk',
    role: 'herbalist',
    speakerName: 'Oona',
    audioUrl: 'assets/audio/barks/bark_herbalist_dusk.mp3',
    trigger: 'time_dusk',
    oneTime: false,
    text: 'The Blight stirs darker after dusk. Watch the mist.',
  },
  {
    id: 'bark_herbalist_wounded',
    role: 'herbalist',
    speakerName: 'Oona',
    audioUrl: 'assets/audio/barks/bark_herbalist_wounded.mp3',
    trigger: 'low_crew_hp',
    oneTime: false,
    text: "Hold a moment. Your wounds won't survive another ambush.",
  },

  // Pip (scout — 4 clips, STRICTLY gated on Pip recruited)
  {
    id: 'bark_scout_ruins',
    role: 'scout',
    speakerName: 'Pip',
    audioUrl: 'assets/audio/barks/bark_scout_ruins.mp3',
    trigger: 'see_ruins',
    oneTime: true,
    text: 'Rotten beams, but scavengers always leave something behind.',
  },
  {
    id: 'bark_scout_enemy',
    role: 'scout',
    speakerName: 'Pip',
    audioUrl: 'assets/audio/barks/bark_scout_enemy.mp3',
    trigger: 'enemy_spotted',
    oneTime: false,
    text: "Ugly lot. Let me slip behind 'em.",
  },
  {
    id: 'bark_scout_dawn',
    role: 'scout',
    speakerName: 'Pip',
    audioUrl: 'assets/audio/barks/bark_scout_dawn.mp3',
    trigger: 'time_dawn',
    oneTime: false,
    text: "Still breathing. That's profit enough for one morning.",
  },
  {
    id: 'bark_scout_loot',
    role: 'scout',
    speakerName: 'Pip',
    audioUrl: 'assets/audio/barks/bark_scout_loot.mp3',
    trigger: 'near_loot_cache',
    oneTime: false,
    text: "Shiny scraps in the mud. Don't mind if I do.",
  },

  // Tamsin (tinker — 4 clips, STRICTLY gated on Tamsin recruited)
  {
    id: 'bark_tinker_bridge',
    role: 'tinker',
    speakerName: 'Tamsin',
    audioUrl: 'assets/audio/barks/bark_tinker_bridge.mp3',
    trigger: 'see_broken_bridge',
    oneTime: true,
    text: 'My charges brought that arch down seven winters ago.',
  },
  {
    id: 'bark_tinker_zone3',
    role: 'tinker',
    speakerName: 'Tamsin',
    audioUrl: 'assets/audio/barks/bark_tinker_zone3.mp3',
    trigger: 'enter_zone3',
    oneTime: true,
    text: 'Smells like old black powder and burned iron.',
  },
  {
    id: 'bark_tinker_gatekeeper',
    role: 'tinker',
    speakerName: 'Tamsin',
    audioUrl: 'assets/audio/barks/bark_tinker_gatekeeper.mp3',
    trigger: 'gatekeeper_defeated',
    oneTime: true,
    text: 'Big bastard went down loud. Road north is clear!',
  },
  {
    id: 'bark_tinker_enemy',
    role: 'tinker',
    speakerName: 'Tamsin',
    audioUrl: 'assets/audio/barks/bark_tinker_enemy.mp3',
    trigger: 'enemy_spotted',
    oneTime: false,
    text: "Stand back! Nothing a heavy charge can't settle.",
  },
];
