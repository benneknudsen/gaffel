// Typed data ported verbatim from design/reference/assets/gaffel.js (prices and copy unchanged).
export type StoreKey = 'lidl' | 'rema' | 'kombi';

export interface PriceSet {
  lidl: number;
  rema: number;
  kombi: number;
}

export interface StoreInfo {
  name: string;
  full: string;
}

export interface FlyerInfo {
  name: string;
  short: string;
  live: boolean;
  count: number;
  day?: string;
}

export interface WeekInfo {
  range: string;
  today: string;
}

export type DayTuple = [string, string];

export interface DishOpt {
  name: string;
  kid: string;
  d: [number, number];
}

export interface Dish {
  id: number;
  day: string;
  dayFull: string;
  cap: string;
  accent: string;
  offerFrom?: string;
  offerText?: string;
  base: PriceSet;
  opts: DishOpt[];
  key: string;
  def: string;
}

export interface Item {
  id: string;
  name: string;
  qty: string;
  dept: string;
  lidl: number;
  rema: number;
  use: number[];
  tag: string;
  custom?: boolean;
}

export interface CustomIngredient {
  name: string;
  qty: string;
  lidl: number;
  rema: number;
}

export interface Recipe {
  id: string;
  name: string;
  cat: string;
  protein: string;
  cuisine: string;
  minutes: number;
  difficulty: string;
  season: string[];
  servings: number;
  kid: string;
  offers: string[];
  base: PriceSet;
  custom?: boolean;
  ing?: CustomIngredient[];
}

export type StringRecord = Record<string, string>;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/* Price helper from the prototype: kombi is the cheaper of the two, minus the flyer difference. */
export function B(lidl: number, rema: number): PriceSet {
  return { lidl, rema, kombi: round2(Math.min(lidl, rema) - 1.75) };
}

export const STORES: Record<StoreKey, StoreInfo> = {
  "lidl": {
    "name": "Lidl",
    "full": "Lidl Silkeborg"
  },
  "rema": {
    "name": "REMA 1000",
    "full": "REMA 1000"
  },
  "kombi": {
    "name": "Kombi",
    "full": "Lidl + REMA 1000"
  }
};

export const FLYERS: Record<string, FlyerInfo> = {
  "lidl": {
    "name": "Lidl Silkeborg",
    "short": "Lidl",
    "live": true,
    "count": 42
  },
  "rema": {
    "name": "REMA 1000",
    "short": "REMA 1000",
    "live": true,
    "count": 28
  },
  "netto": {
    "name": "Netto Borgergade",
    "short": "Netto",
    "live": false,
    "day": "søndag",
    "count": 0
  }
};

export const WEEKS: Record<number, WeekInfo> = {
  "45": {
    "range": "2.–8. nov",
    "today": "2026-11-03"
  },
  "46": {
    "range": "9.–15. nov",
    "today": "2026-11-09"
  },
  "47": {
    "range": "16.–22. nov",
    "today": "2026-11-16"
  }
};

export const WEEK_NOS: number[] = [
  45,
  46,
  47
];

export const DAYS: DayTuple[] = [
  [
    "man",
    "Man"
  ],
  [
    "tir",
    "Tir"
  ],
  [
    "ons",
    "Ons"
  ],
  [
    "tor",
    "Tor"
  ],
  [
    "fre",
    "Fre"
  ],
  [
    "lor",
    "Lør"
  ],
  [
    "son",
    "Søn"
  ]
];

export const STATUS: StringRecord = {
  "new": "ikke startet",
  "draft": "kladde",
  "locked": "låst"
};

export const KID = "Laves mild og skæres i børnevenlige stykker.";

export const DISHES: Dish[] = [
  {
    "id": 1,
    "day": "Man",
    "dayFull": "Mandag",
    "cap": "M",
    "accent": "sage",
    "base": {
      "lidl": 32.4,
      "rema": 38.95,
      "kombi": 31.4
    },
    "opts": [
      {
        "name": "Kartoffel-porre-suppe med sprøde bacontern & purløg",
        "kid": "Suppen blendes mild; bacontern serveres ved siden af.",
        "d": [
          0,
          0
        ]
      },
      {
        "name": "Blomkålssuppe med brunet smør & ristede hasselnødder",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          2.5,
          1.9
        ]
      },
      {
        "name": "Gulerodssuppe med ingefær & sprødt rugbrød",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          -4.1,
          -3.6
        ]
      },
      {
        "name": "Jordskokkesuppe med æble & sprød bacon",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          8.2,
          9.4
        ]
      }
    ],
    "key": "man",
    "def": "r-kartoffelsuppe"
  },
  {
    "id": 2,
    "day": "Tir",
    "dayFull": "Tirsdag",
    "cap": "T",
    "accent": "ochre",
    "base": {
      "lidl": 54.75,
      "rema": 63.2,
      "kombi": 52.1
    },
    "opts": [
      {
        "name": "Friske vietnamesiske forårsruller med kylling, mango & peanutdip",
        "kid": "Dippen laves uden chili; rullerne skæres i tre stykker.",
        "d": [
          0,
          0
        ]
      },
      {
        "name": "Rispapirruller med rejer, agurk & lime-dip",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          8.2,
          7.1
        ]
      },
      {
        "name": "Lune fladbrød med kylling, mangosalsa & yoghurt",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          -4.1,
          -5.25
        ]
      },
      {
        "name": "Nudelsalat med kylling, mango & peanuts",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          1.75,
          2.3
        ]
      }
    ],
    "key": "tir",
    "def": "r-forarsruller"
  },
  {
    "id": 3,
    "day": "Tor",
    "dayFull": "Torsdag",
    "cap": "T",
    "accent": "terra",
    "offerFrom": "2026-11-05",
    "offerText": "Tilbud fra tors 5/11",
    "base": {
      "lidl": 58.95,
      "rema": 69.9,
      "kombi": 55.95
    },
    "opts": [
      {
        "name": "Ovnbagt hel kylling med rosmarin-kartofler & sprød hvidkålssalat",
        "kid": "Kyllingen pilles fra benet og skæres i små stykker.",
        "d": [
          0,
          0
        ]
      },
      {
        "name": "Ovnbagte kyllingelår med citron-kartofler & spidskål",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          -4.1,
          -2.95
        ]
      },
      {
        "name": "Hel kylling i gryde med rodfrugter & persille",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          2.5,
          3.8
        ]
      },
      {
        "name": "Sprængt nakkefilet med rosmarin-kartofler & hvidkål",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          8.2,
          6.45
        ]
      }
    ],
    "key": "tor",
    "def": "r-ovnkylling"
  },
  {
    "id": 4,
    "day": "Fre",
    "dayFull": "Fredag",
    "cap": "F",
    "accent": "blue",
    "base": {
      "lidl": 52.25,
      "rema": 62.75,
      "kombi": 50.45
    },
    "opts": [
      {
        "name": "Kremet pastapande med salsiccia-kødboller, rød peberfrugt & Grana Padano",
        "kid": "Kødbollerne halveres; Sommers portion krydres ikke ekstra.",
        "d": [
          0,
          0
        ]
      },
      {
        "name": "Pastapande med linser, rød peberfrugt & Grana Padano",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          -4.1,
          -4.85
        ]
      },
      {
        "name": "Rigatoni med salsiccia, fennikel & tomat",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          2.5,
          1.6
        ]
      },
      {
        "name": "Cremet orzotto med salsiccia & spinat",
        "kid": "Laves mild og skæres i børnevenlige stykker.",
        "d": [
          8.2,
          9.9
        ]
      }
    ],
    "key": "fre",
    "def": "r-salsicciapasta"
  }
];

export const ITEMS: Item[] = [
  {
    "id": "kartofler",
    "name": "Kartofler",
    "qty": "2 kg",
    "dept": "groent",
    "lidl": 12.95,
    "rema": 16.95,
    "use": [
      1,
      3
    ],
    "tag": "PRISBOG"
  },
  {
    "id": "porrer",
    "name": "Porrer",
    "qty": "3 stk",
    "dept": "groent",
    "lidl": 9.95,
    "rema": 8.95,
    "use": [
      1
    ],
    "tag": "AVISTILBUD"
  },
  {
    "id": "mango",
    "name": "Mango",
    "qty": "1 stk",
    "dept": "groent",
    "lidl": 8,
    "rema": 5.35,
    "use": [
      2
    ],
    "tag": "AVISTILBUD"
  },
  {
    "id": "purloeg",
    "name": "Purløg",
    "qty": "1 bundt",
    "dept": "groent",
    "lidl": 5.95,
    "rema": 9.95,
    "use": [
      1
    ],
    "tag": ""
  },
  {
    "id": "hvidkaal",
    "name": "Hvidkål",
    "qty": "½ hoved",
    "dept": "groent",
    "lidl": 4.95,
    "rema": 6.95,
    "use": [
      3
    ],
    "tag": ""
  },
  {
    "id": "peber",
    "name": "Rød peberfrugt",
    "qty": "1 stk",
    "dept": "groent",
    "lidl": 4,
    "rema": 5.75,
    "use": [
      4
    ],
    "tag": ""
  },
  {
    "id": "rosmarin",
    "name": "Rosmarin",
    "qty": "1 potte",
    "dept": "groent",
    "lidl": 3.5,
    "rema": 5,
    "use": [
      3
    ],
    "tag": ""
  },
  {
    "id": "gulerod",
    "name": "Gulerødder",
    "qty": "500 g",
    "dept": "groent",
    "lidl": 3.5,
    "rema": 5,
    "use": [
      2
    ],
    "tag": ""
  },
  {
    "id": "kylling",
    "name": "Hel kylling",
    "qty": "1,4 kg",
    "dept": "koed",
    "lidl": 39.95,
    "rema": 36.95,
    "use": [
      3
    ],
    "tag": "AVISTILBUD"
  },
  {
    "id": "bryst",
    "name": "Kyllingebryst",
    "qty": "400 g",
    "dept": "koed",
    "lidl": 29.95,
    "rema": 42.95,
    "use": [
      2
    ],
    "tag": ""
  },
  {
    "id": "salsiccia",
    "name": "Salsiccia",
    "qty": "400 g",
    "dept": "koed",
    "lidl": 27.95,
    "rema": 36.95,
    "use": [
      4
    ],
    "tag": "AVISTILBUD"
  },
  {
    "id": "bacon",
    "name": "Bacon i tern",
    "qty": "200 g",
    "dept": "koed",
    "lidl": 11.95,
    "rema": 16.95,
    "use": [
      1
    ],
    "tag": "PRISBOG"
  },
  {
    "id": "floede",
    "name": "Piskefløde",
    "qty": "½ l",
    "dept": "mejeri",
    "lidl": 12.8,
    "rema": 15.95,
    "use": [
      1,
      4
    ],
    "tag": "PRISBOG"
  },
  {
    "id": "grana",
    "name": "Grana Padano",
    "qty": "150 g",
    "dept": "mejeri",
    "lidl": 22.95,
    "rema": 21.15,
    "use": [
      4
    ],
    "tag": "PRISBOG"
  }
];

export const DEPTS: StringRecord = {
  "groent": "Grønt",
  "koed": "Kød & Fjerkræ",
  "mejeri": "Mejeri"
};

export const PANTRY: string[] = [
  "Olivenolie",
  "Rispapir",
  "Pasta",
  "Hvidløg",
  "Peanutbutter",
  "Salt & peber"
];

export const CHECKED0: string[] = [
  "kartofler",
  "porrer",
  "mango",
  "kylling",
  "bryst",
  "salsiccia",
  "bacon",
  "floede",
  "grana"
];

export const NEWS: { store: StoreKey; sum: number; drops: Record<string, number> } = {
  "store": "rema",
  "sum": 22.1,
  "drops": {
    "bryst": 8.45,
    "kylling": 7.9,
    "salsiccia": 5.75
  }
};

export const SEASON_ALL: string[] = [
  "forar",
  "sommer",
  "efteraar",
  "vinter"
];

export const SEASONS: StringRecord = {
  "forar": "Forår",
  "sommer": "Sommer",
  "efteraar": "Efterår",
  "vinter": "Vinter"
};

export const CATS: StringRecord = {
  "suppe": "Suppe",
  "salat": "Salat",
  "gryde": "Gryde",
  "kød": "Kød",
  "fisk": "Fisk",
  "vegetar": "Vegetar",
  "pasta": "Pasta",
  "burger": "Burger",
  "pizza": "Pizza",
  "bradret": "Fladbrød"
};

export const CAT_ORDER: string[] = [
  "suppe",
  "salat",
  "gryde",
  "kød",
  "fisk",
  "vegetar",
  "pasta",
  "burger",
  "pizza",
  "bradret"
];

export const PROTEINS: StringRecord = {
  "oksekød": "Oksekød",
  "svinekød": "Svinekød",
  "kylling": "Fjerkræ",
  "fisk": "Fisk",
  "æg": "Æg",
  "bønner": "Bønner",
  "ingen": "Ingen"
};

export const CUISINES: StringRecord = {
  "dansk": "Dansk",
  "italiensk": "Italiensk",
  "asiatisk": "Asiatisk",
  "mexicansk": "Mexicansk",
  "indisk": "Indisk"
};

export const DIFFS: StringRecord = {
  "let": "Let",
  "mellem": "Mellem",
  "svær": "Svær"
};

export const RECIPES: Recipe[] = [
  {
    "id": "r-kartoffelsuppe",
    "name": "Kartoffel-porre-suppe med sprøde bacontern & purløg",
    "cat": "suppe",
    "protein": "svinekød",
    "cuisine": "dansk",
    "minutes": 35,
    "difficulty": "let",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Suppen blendes mild; bacontern serveres ved siden af.",
    "offers": [
      "kartofler",
      "porrer",
      "bacon"
    ],
    "base": {
      "lidl": 32.4,
      "rema": 38.95,
      "kombi": 30.65
    }
  },
  {
    "id": "r-blomkaalssuppe",
    "name": "Blomkålssuppe med brunet smør & ristede hasselnødder",
    "cat": "suppe",
    "protein": "ingen",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Nødderne vendes i en skål ved siden af, så børnene kan vælge dem fra.",
    "offers": [
      "floede"
    ],
    "base": {
      "lidl": 30.5,
      "rema": 35.2,
      "kombi": 28.75
    }
  },
  {
    "id": "r-gulerodssuppe",
    "name": "Gulerodssuppe med ingefær & sprødt rugbrød",
    "cat": "suppe",
    "protein": "ingen",
    "cuisine": "dansk",
    "minutes": 28,
    "difficulty": "let",
    "season": [
      "forar",
      "efteraar"
    ],
    "servings": 4,
    "kid": "Ingefæren skæres ned til en tredjedel i børneportionen.",
    "offers": [
      "gulerod"
    ],
    "base": {
      "lidl": 28.9,
      "rema": 33.4,
      "kombi": 27.15
    }
  },
  {
    "id": "r-jordskokkesuppe",
    "name": "Jordskokkesuppe med æble & sprød bacon",
    "cat": "suppe",
    "protein": "svinekød",
    "cuisine": "dansk",
    "minutes": 40,
    "difficulty": "mellem",
    "season": [
      "vinter"
    ],
    "servings": 4,
    "kid": "Skrælles godt og blendes helt glat, så barnet ikke møder fibre.",
    "offers": [
      "bacon"
    ],
    "base": {
      "lidl": 38.6,
      "rema": 44.1,
      "kombi": 36.85
    }
  },
  {
    "id": "r-tomatasuppe",
    "name": "Tomatasuppe med basilikum & grillede ostemadder",
    "cat": "suppe",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 25,
    "difficulty": "let",
    "season": [
      "sommer",
      "efteraar"
    ],
    "servings": 4,
    "kid": "Serveres lunken med ostemadderne skåret i stave.",
    "offers": [
      "peber"
    ],
    "base": {
      "lidl": 27.4,
      "rema": 31.8,
      "kombi": 25.65
    }
  },
  {
    "id": "r-kyllingesalat",
    "name": "Frisk kyllingesalat med koriander, mango & peanuts",
    "cat": "salat",
    "protein": "kylling",
    "cuisine": "asiatisk",
    "minutes": 25,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Salaten blandes uden chili, og peanuts gives som tilbehør.",
    "offers": [
      "mango",
      "bryst"
    ],
    "base": {
      "lidl": 48.2,
      "rema": 55.6,
      "kombi": 46.45
    }
  },
  {
    "id": "r-forarsruller",
    "name": "Friske forårsruller med kylling, mango & peanutdip",
    "cat": "salat",
    "protein": "kylling",
    "cuisine": "asiatisk",
    "minutes": 35,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Dippen laves uden chili; rullerne skæres i tre stykker.",
    "offers": [
      "mango",
      "bryst",
      "gulerod"
    ],
    "base": {
      "lidl": 54.75,
      "rema": 63.2,
      "kombi": 53
    }
  },
  {
    "id": "r-tomatsalat",
    "name": "Tomat- og mozzarellasalat med basilikum",
    "cat": "salat",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 15,
    "difficulty": "let",
    "season": [
      "sommer"
    ],
    "servings": 4,
    "kid": "Serveres med et stykke brød ved siden af, så det mætter.",
    "offers": [
      "peber"
    ],
    "base": {
      "lidl": 34.6,
      "rema": 39.9,
      "kombi": 32.85
    }
  },
  {
    "id": "r-linsesalat",
    "name": "Linsesalat med rødbede, feta & ristede kerner",
    "cat": "salat",
    "protein": "bønner",
    "cuisine": "dansk",
    "minutes": 25,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Rødbeden skæres i små tern, så den ikke dominerer.",
    "offers": [],
    "base": {
      "lidl": 31.2,
      "rema": 36.4,
      "kombi": 29.45
    }
  },
  {
    "id": "r-rejecocktail",
    "name": "Rejecocktail med avocado, citron & rugbrød",
    "cat": "salat",
    "protein": "fisk",
    "cuisine": "dansk",
    "minutes": 20,
    "difficulty": "let",
    "season": [
      "sommer",
      "efteraar"
    ],
    "servings": 2,
    "kid": "Anrettes adskilt, så dressingen kan vælges til eller fra.",
    "offers": [],
    "base": {
      "lidl": 52.3,
      "rema": 58.7,
      "kombi": 50.55
    }
  },
  {
    "id": "r-biksemad",
    "name": "Biksemad med ristede kartofler & spejlæg",
    "cat": "gryde",
    "protein": "æg",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Ægget steges fast og lægges ovenpå, ikke rørt ind.",
    "offers": [
      "kartofler",
      "bacon"
    ],
    "base": {
      "lidl": 36.4,
      "rema": 42.1,
      "kombi": 34.65
    }
  },
  {
    "id": "r-kyllingegryde",
    "name": "Kyllingegryde med paprika, fløde & ris",
    "cat": "gryde",
    "protein": "kylling",
    "cuisine": "dansk",
    "minutes": 45,
    "difficulty": "mellem",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Paprikaen vælges mild, og gryden koges uden chili.",
    "offers": [
      "kylling",
      "floede"
    ],
    "base": {
      "lidl": 56.8,
      "rema": 64.2,
      "kombi": 55.05
    }
  },
  {
    "id": "r-chili",
    "name": "Chili con carne med kidneybønner & ris",
    "cat": "gryde",
    "protein": "oksekød",
    "cuisine": "mexicansk",
    "minutes": 50,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "En mild portion tages fra, før krydderierne kommer i.",
    "offers": [
      "peber"
    ],
    "base": {
      "lidl": 49.9,
      "rema": 56.3,
      "kombi": 48.15
    }
  },
  {
    "id": "r-daal",
    "name": "Daal med røde linser, ingefær & naan",
    "cat": "gryde",
    "protein": "bønner",
    "cuisine": "indisk",
    "minutes": 35,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Naan brækkes i stykker, og daalen serveres uden chili.",
    "offers": [
      "gulerod"
    ],
    "base": {
      "lidl": 33.7,
      "rema": 38.2,
      "kombi": 31.95
    }
  },
  {
    "id": "r-fiskegryde",
    "name": "Fiskegryde med fennikel, tomat & kartofler",
    "cat": "gryde",
    "protein": "fisk",
    "cuisine": "italiensk",
    "minutes": 40,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Fisken vendes i små stykker, så den er nem at spise med ske.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 58.4,
      "rema": 65.1,
      "kombi": 56.65
    }
  },
  {
    "id": "r-andebryst",
    "name": "Stegt andebryst med rødkål & brunede kartofler",
    "cat": "kød",
    "protein": "kylling",
    "cuisine": "dansk",
    "minutes": 45,
    "difficulty": "mellem",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Skæres i tynde skiver; kartoflerne laves uden sukker til barnet.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 66.4,
      "rema": 72.9,
      "kombi": 64.65
    }
  },
  {
    "id": "r-ovnkylling",
    "name": "Ovnbagt hel kylling med rosmarin-kartofler & sprød hvidkålssalat",
    "cat": "kød",
    "protein": "kylling",
    "cuisine": "dansk",
    "minutes": 60,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Kyllingen pilles fra benet og skæres i små stykker.",
    "offers": [
      "kylling",
      "kartofler",
      "hvidkaal",
      "rosmarin"
    ],
    "base": {
      "lidl": 58.95,
      "rema": 69.9,
      "kombi": 57.2
    }
  },
  {
    "id": "r-nakkefilet",
    "name": "Sprængt nakkefilet med rosmarin-kartofler & hvidkål",
    "cat": "kød",
    "protein": "svinekød",
    "cuisine": "dansk",
    "minutes": 70,
    "difficulty": "svær",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Kødet trækkes fra hinanden i små stykker og serveres uden sennep.",
    "offers": [
      "kartofler",
      "hvidkaal",
      "rosmarin"
    ],
    "base": {
      "lidl": 62.1,
      "rema": 70.4,
      "kombi": 60.35
    }
  },
  {
    "id": "r-boef",
    "name": "Bøf med bløde løg, pebersovs & ovnkartofler",
    "cat": "kød",
    "protein": "oksekød",
    "cuisine": "dansk",
    "minutes": 35,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Bøffen skæres i strimler, og sovsen serveres ved siden af.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 64.8,
      "rema": 71.9,
      "kombi": 63.05
    }
  },
  {
    "id": "r-koteletter",
    "name": "Koteletter i fad med æbler, løg & kartoffelmos",
    "cat": "kød",
    "protein": "svinekød",
    "cuisine": "dansk",
    "minutes": 55,
    "difficulty": "let",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Mosen laves uden smørklat, så den er mild.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 52.6,
      "rema": 59.3,
      "kombi": 50.85
    }
  },
  {
    "id": "r-fiskefrikadeller",
    "name": "Fiskefrikadeller med remoulade & aftensmænd",
    "cat": "fisk",
    "protein": "fisk",
    "cuisine": "dansk",
    "minutes": 40,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Frikadellerne laves små, og remouladen kommer i en skål ved siden af.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 47.8,
      "rema": 54.2,
      "kombi": 46.05
    }
  },
  {
    "id": "r-laks",
    "name": "Ovnbagt laks med citron, asparges & nye kartofler",
    "cat": "fisk",
    "protein": "fisk",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Laksen deles i små stykker, og citronen serveres separat.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 64.2,
      "rema": 70.8,
      "kombi": 62.45
    }
  },
  {
    "id": "r-fisketern",
    "name": "Fisketern i pande med kartofler, ærter & persille",
    "cat": "fisk",
    "protein": "fisk",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Ærterne blandes i efter fisken, så de kan sorteres fra.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 55.4,
      "rema": 61.1,
      "kombi": 53.65
    }
  },
  {
    "id": "r-fisketacos",
    "name": "Fisketacos med rødkål, lime & yoghurt",
    "cat": "fisk",
    "protein": "fisk",
    "cuisine": "mexicansk",
    "minutes": 35,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Fisken fyldes i bløde tortillas, og limen kommer på bordet.",
    "offers": [
      "hvidkaal"
    ],
    "base": {
      "lidl": 51.7,
      "rema": 58.9,
      "kombi": 49.95
    }
  },
  {
    "id": "r-makrel",
    "name": "Røget makrel i fad med kartoffel, løg & rugbrød",
    "cat": "fisk",
    "protein": "fisk",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Makrellen smuldres, så benene kan ses og fjernes.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 42.3,
      "rema": 48.6,
      "kombi": 40.55
    }
  },
  {
    "id": "r-linsecurry",
    "name": "Linsecurry med kokosmælk & ris",
    "cat": "vegetar",
    "protein": "bønner",
    "cuisine": "indisk",
    "minutes": 35,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "En portion tages fra, før chilien kommer i.",
    "offers": [
      "gulerod"
    ],
    "base": {
      "lidl": 34.9,
      "rema": 40.2,
      "kombi": 33.15
    }
  },
  {
    "id": "r-groentsagswok",
    "name": "Grøntsagswok med tofu, ingefær & nudler",
    "cat": "vegetar",
    "protein": "bønner",
    "cuisine": "asiatisk",
    "minutes": 25,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Tofuen steges fast, så den ikke smuldrer i børneportionen.",
    "offers": [
      "gulerod",
      "peber"
    ],
    "base": {
      "lidl": 38.4,
      "rema": 44.7,
      "kombi": 36.65
    }
  },
  {
    "id": "r-vegetarlasagne",
    "name": "Vegetarlasagne med squash, spinat & béchamel",
    "cat": "vegetar",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 60,
    "difficulty": "mellem",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Skæres i firkanter, så den er nem at spise med gaflen.",
    "offers": [
      "floede",
      "grana"
    ],
    "base": {
      "lidl": 45.6,
      "rema": 51.9,
      "kombi": 43.85
    }
  },
  {
    "id": "r-falafel",
    "name": "Falafel med hummus, syltet rødløg & fladbrød",
    "cat": "vegetar",
    "protein": "bønner",
    "cuisine": "indisk",
    "minutes": 35,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Falafelen halveres, og løget lægges ved siden af.",
    "offers": [
      "gulerod"
    ],
    "base": {
      "lidl": 36.2,
      "rema": 41.8,
      "kombi": 34.45
    }
  },
  {
    "id": "r-gratin",
    "name": "Blomkålsgratin med kartoffel, æg & krydderurter",
    "cat": "vegetar",
    "protein": "æg",
    "cuisine": "dansk",
    "minutes": 45,
    "difficulty": "let",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Gratinen køles to minutter, så den ikke brænder.",
    "offers": [
      "floede",
      "kartofler"
    ],
    "base": {
      "lidl": 36.8,
      "rema": 42.4,
      "kombi": 35.05
    }
  },
  {
    "id": "r-rigatoni",
    "name": "Rigatoni med kødsovs & parmesan",
    "cat": "pasta",
    "protein": "oksekød",
    "cuisine": "italiensk",
    "minutes": 40,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Sovsen laves mild, og parmesanen rives over ved bordet.",
    "offers": [
      "peber",
      "grana"
    ],
    "base": {
      "lidl": 46.9,
      "rema": 53.4,
      "kombi": 45.15
    }
  },
  {
    "id": "r-salsicciapasta",
    "name": "Kremet pastapande med salsiccia-kødboller, rød peberfrugt & Grana Padano",
    "cat": "pasta",
    "protein": "svinekød",
    "cuisine": "italiensk",
    "minutes": 35,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Kødbollerne halveres; Sommers portion krydres ikke ekstra.",
    "offers": [
      "salsiccia",
      "peber",
      "grana",
      "floede"
    ],
    "base": {
      "lidl": 52.25,
      "rema": 62.75,
      "kombi": 50.5
    }
  },
  {
    "id": "r-pestopasta",
    "name": "Pasta med grøn pesto, ærter & citron",
    "cat": "pasta",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 20,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Pestoen røres i lidt ad gangen, så smagen ikke bliver for kraftig.",
    "offers": [
      "grana"
    ],
    "base": {
      "lidl": 33.2,
      "rema": 38.6,
      "kombi": 31.45
    }
  },
  {
    "id": "r-lasagne",
    "name": "Lasagne med oksekød, tomat & béchamel",
    "cat": "pasta",
    "protein": "oksekød",
    "cuisine": "italiensk",
    "minutes": 70,
    "difficulty": "svær",
    "season": [
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Skæres i små stykker og køles lidt før servering.",
    "offers": [
      "floede",
      "grana"
    ],
    "base": {
      "lidl": 58.3,
      "rema": 65.7,
      "kombi": 56.55
    }
  },
  {
    "id": "r-pastabage",
    "name": "Pastabage med squash, fløde & ost",
    "cat": "pasta",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 45,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Osten kommes på efter bagningen i børneportionen.",
    "offers": [
      "floede",
      "grana"
    ],
    "base": {
      "lidl": 39.7,
      "rema": 45.1,
      "kombi": 37.95
    }
  },
  {
    "id": "r-boerneburger",
    "name": "Børneburger med rødbedesalat & sprøde kartofler",
    "cat": "burger",
    "protein": "svinekød",
    "cuisine": "dansk",
    "minutes": 35,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Burgere serveres i børnevenlige stykker; salaten mild.",
    "offers": [
      "bacon",
      "gulerod",
      "kartofler"
    ],
    "base": {
      "lidl": 46,
      "rema": 54,
      "kombi": 44.25
    }
  },
  {
    "id": "r-okseburger",
    "name": "Dobbelt okseburger med cheddar, syltet agurk & fritter",
    "cat": "burger",
    "protein": "oksekød",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Den ene bøf kan udelades, så burgeren bliver barnevenlig.",
    "offers": [
      "kartofler"
    ],
    "base": {
      "lidl": 62.4,
      "rema": 69.8,
      "kombi": 60.65
    }
  },
  {
    "id": "r-kyllingeburger",
    "name": "Kyllingeburger med coleslaw & mild chili-mayo",
    "cat": "burger",
    "protein": "kylling",
    "cuisine": "dansk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Mayoen laves uden chili til børneportionen.",
    "offers": [
      "bryst",
      "hvidkaal"
    ],
    "base": {
      "lidl": 51.3,
      "rema": 58.2,
      "kombi": 49.55
    }
  },
  {
    "id": "r-falafelburger",
    "name": "Falafelburger med hummus, tomat & rugbrød",
    "cat": "burger",
    "protein": "bønner",
    "cuisine": "indisk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Serveres åben, så barnet selv kan lægge på.",
    "offers": [
      "peber"
    ],
    "base": {
      "lidl": 41.5,
      "rema": 47.9,
      "kombi": 39.75
    }
  },
  {
    "id": "r-pizzafredag",
    "name": "Pizza fredag med peberfrugt & mozzarella",
    "cat": "pizza",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 40,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Børnehalvdelen får kun ost og peberfrugt.",
    "offers": [
      "peber",
      "grana"
    ],
    "base": {
      "lidl": 44.8,
      "rema": 51.2,
      "kombi": 43.05
    }
  },
  {
    "id": "r-pizzasalsiccia",
    "name": "Pizza med salsiccia, fennikel & mozzarella",
    "cat": "pizza",
    "protein": "svinekød",
    "cuisine": "italiensk",
    "minutes": 45,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Salsicciaen smuldres groft, så den er nem at fjerne.",
    "offers": [
      "salsiccia",
      "grana"
    ],
    "base": {
      "lidl": 53.6,
      "rema": 60.1,
      "kombi": 51.85
    }
  },
  {
    "id": "r-pizzakylling",
    "name": "Pizza med kylling, rødløg & barbecue",
    "cat": "pizza",
    "protein": "kylling",
    "cuisine": "dansk",
    "minutes": 45,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Barbecuesaucen lægges i en stribe, ikke over hele pizzaen.",
    "offers": [
      "bryst"
    ],
    "base": {
      "lidl": 55.2,
      "rema": 62.4,
      "kombi": 53.45
    }
  },
  {
    "id": "r-pizzavegetar",
    "name": "Pizza med grønt, oliven & mozzarella",
    "cat": "pizza",
    "protein": "ingen",
    "cuisine": "italiensk",
    "minutes": 40,
    "difficulty": "let",
    "season": [
      "sommer",
      "efteraar"
    ],
    "servings": 4,
    "kid": "Oliven serveres i en skål ved siden af.",
    "offers": [
      "peber",
      "grana"
    ],
    "base": {
      "lidl": 42.9,
      "rema": 48.3,
      "kombi": 41.15
    }
  },
  {
    "id": "r-fladbroed",
    "name": "Fladbrød med falafel, hummus & syltet rødløg",
    "cat": "bradret",
    "protein": "bønner",
    "cuisine": "indisk",
    "minutes": 30,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Fyldet lægges på bordet, så barnet selv samler sit fladbrød.",
    "offers": [
      "gulerod"
    ],
    "base": {
      "lidl": 35.6,
      "rema": 41.2,
      "kombi": 33.85
    }
  },
  {
    "id": "r-wraps",
    "name": "Kyllingewraps med spidskål, mango & yoghurt",
    "cat": "bradret",
    "protein": "kylling",
    "cuisine": "mexicansk",
    "minutes": 25,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer"
    ],
    "servings": 4,
    "kid": "Wrappen rulles stramt og skæres i to stykker.",
    "offers": [
      "mango",
      "bryst"
    ],
    "base": {
      "lidl": 43.4,
      "rema": 49.8,
      "kombi": 41.65
    }
  },
  {
    "id": "r-pita",
    "name": "Pita med krydret oksekød, tomat & mynte-yoghurt",
    "cat": "bradret",
    "protein": "oksekød",
    "cuisine": "indisk",
    "minutes": 35,
    "difficulty": "mellem",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Kødet krydres let, og yoghurten kommer i en skål ved siden af.",
    "offers": [
      "peber"
    ],
    "base": {
      "lidl": 49.2,
      "rema": 55.6,
      "kombi": 47.45
    }
  },
  {
    "id": "r-quesadillas",
    "name": "Quesadillas med bønner, majs & cheddar",
    "cat": "bradret",
    "protein": "bønner",
    "cuisine": "mexicansk",
    "minutes": 25,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 4,
    "kid": "Skæres i trekanter, så de er nemme at holde.",
    "offers": [
      "grana"
    ],
    "base": {
      "lidl": 37.9,
      "rema": 43.5,
      "kombi": 36.15
    }
  },
  {
    "id": "r-rugbroedsmad",
    "name": "Rugbrødsmadder med æg, rejer & avocado",
    "cat": "bradret",
    "protein": "æg",
    "cuisine": "dansk",
    "minutes": 15,
    "difficulty": "let",
    "season": [
      "forar",
      "sommer",
      "efteraar",
      "vinter"
    ],
    "servings": 2,
    "kid": "Rejerne lægges på de voksnes madder, æg på børnenes.",
    "offers": [],
    "base": {
      "lidl": 39.4,
      "rema": 45.8,
      "kombi": 37.65
    }
  }
];

export const SLOT_RECIPE: Record<number, string> = {
  "1": "r-kartoffelsuppe",
  "2": "r-forarsruller",
  "3": "r-ovnkylling",
  "4": "r-salsicciapasta"
};

export const METHOD: StringRecord = {
  "suppe": "gryde",
  "gryde": "gryde",
  "kød": "ovn",
  "fisk": "pande",
  "pasta": "pande",
  "vegetar": "pande",
  "salat": "kold",
  "burger": "pande",
  "pizza": "ovn",
  "bradret": "pande"
};

export const OWN_KEY = "gaffel-egne-reter";
