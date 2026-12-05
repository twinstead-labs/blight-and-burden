export interface VillageRuinNpc {
  id: 'blacksmith' | 'apothecary' | 'stables' | 'wall';
  buildingName: string;
  npcName: string;
  lv1Cost: string;
  lv2Cost: string;
}

export const VILLAGE_RUINS: readonly VillageRuinNpc[] = [
  {
    id: 'blacksmith',
    buildingName: 'Blacksmith',
    npcName: 'Garrick',
    lv1Cost: '50 Silver + 2 Timber',
    lv2Cost: '120 Silver + 2 Timber + 1 Crystal',
  },
  {
    id: 'apothecary',
    buildingName: 'Apothecary',
    npcName: 'Maren',
    lv1Cost: '40 Silver + 1 Timber',
    lv2Cost: '100 Silver + 2 Timber',
  },
  {
    id: 'stables',
    buildingName: 'Wainwright & Stables',
    npcName: 'Alden',
    lv1Cost: '60 Silver + 2 Timber',
    lv2Cost: '140 Silver + 3 Timber + 1 Crystal',
  },
  {
    id: 'wall',
    buildingName: 'Ashenford Wall',
    npcName: 'Captain Serra',
    lv1Cost: '55 Silver + 3 Timber',
    lv2Cost: '130 Silver + 4 Timber + 1 Crystal',
  },
];
