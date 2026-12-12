// Recipe drafts, scaling, swaps and the deterministic allergen filter, ported
// from design/reference/assets/gaffel.js (lines 1175-1652). Pure: the week
// state and setup are passed in explicitly; shared data and price helpers are
// imported from gaffel-data.ts / gaffel-state.ts, never copied.

import { ITEMS, PANTRY, type PriceSet, type Recipe, type StoreKey } from './gaffel-data';
import {
  flyersLive,
  isNew,
  itemById,
  recipeById,
  round2,
  type Setup,
  type WeekState,
} from './gaffel-state';

export interface DraftIngredient {
  n: string;
  q: number;
  u: string;
  key: string | null;
  pantry?: boolean;
}

export interface DraftStep {
  t: string;
  d: string;
  timerSec: number;
  dNoDairy?: string;
  dNoPeanuts?: string;
  dNoEgg?: string;
  dNoGluten?: string;
}

/* A raw model draft before the allergen filter has run (draft contract, §1.12). */
export interface RawExampleDraft {
  servings: number;
  ingredients: DraftIngredient[];
  steps: DraftStep[];
  tips: string[];
}

export interface RemovedIngredient {
  n: string;
  allergen: string;
}

export interface RecipeDraft {
  servings: number;
  ingredients: DraftIngredient[];
  steps: Array<{ t: string; d: string; timerSec: number }>;
  tips: string[];
  allergens: string[];
  removed: RemovedIngredient[];
}

export interface IngredientSwapAlt {
  n: string;
  pantry?: boolean;
  delta: PriceSet;
}

export interface IngredientStatus {
  code: 'home' | 'list' | 'missing';
  label: string;
  icon: 'check' | 'dot' | 'missing';
}

export interface WeekContextStats {
  adults: number;
  kids: number;
  houseShort: string;
  pantryCount: number;
  listCount: number;
  offerCount: number;
  summary: string;
}

/* Prototype only: example model output, not shipped content. Values are
   transcribed from the source; ITEM_SWAPS.bryst[2].n carries the source
   correction ('Kikærter, ristede', no leading space). */
export const EXAMPLE_DRAFTS: Record<string, RawExampleDraft> =
  {
  "r-kartoffelsuppe": {
    "servings": 4,
    "ingredients": [
      {
        "n": "Kartofler",
        "q": 900,
        "u": "g",
        "key": "kartofler"
      },
      {
        "n": "Porrer",
        "q": 3,
        "u": "stk",
        "key": "porrer"
      },
      {
        "n": "Bacon i tern",
        "q": 200,
        "u": "g",
        "key": "bacon"
      },
      {
        "n": "Fløde",
        "q": 250,
        "u": "ml",
        "key": "floede"
      },
      {
        "n": "Purløg",
        "q": 1,
        "u": "bundt",
        "key": "purloeg"
      },
      {
        "n": "Grøntsagsbouillon",
        "q": 750,
        "u": "ml",
        "key": null
      },
      {
        "n": "Hvidløg",
        "q": 2,
        "u": "fed",
        "key": null
      },
      {
        "n": "Olivenolie",
        "q": 2,
        "u": "spsk",
        "key": null
      }
    ],
    "steps": [
      {
        "t": "Gør grøntsagerne klar",
        "d": "Skræl kartoflerne og skær dem i grove tern. Flæk porrerne på langs, skyl sandet grundigt ud og snit dem i skiver sammen med hvidløget.",
        "timerSec": 0
      },
      {
        "t": "Sautér og kog mørt",
        "d": "Varm olivenolie i en rummelig gryde, vend porrer og hvidløg i 3 minutter uden at de tager farve, og hæld kartofler samt bouillon ved. Lad det simre under låg.",
        "timerSec": 900
      },
      {
        "t": "Rist bacontern sprøde",
        "d": "Steg baconternene på en tør pande ved middel varme, til fedtet er smeltet fra og ternene er gyldne. Læg dem på køkkenrulle og klip purløget fint.",
        "timerSec": 360
      },
      {
        "t": "Blend og rund af",
        "d": "Blend suppen helt glat med stavblender, rør fløden i ved lav varme og smag til med salt og friskkværnet peber. Top med bacon og purløg i skåle ved bordet.",
        "dNoDairy": "Blend suppen helt glat med stavblender, justér konsistensen med lidt ekstra varm bouillon og et skvæt olivenolie, og smag til med salt og peber.",
        "timerSec": 0
      }
    ],
    "tips": [
      "Gem lidt af kogevandet før du blender, så du selv kan styre hvor tyk suppen bliver.",
      "Bacon og purløg i skåle ved bordet gør det let for barnet selv at vælge topping."
    ]
  },
  "r-kyllingesalat": {
    "servings": 4,
    "ingredients": [
      {
        "n": "Kyllingebryst",
        "q": 450,
        "u": "g",
        "key": "bryst"
      },
      {
        "n": "Mango",
        "q": 1,
        "u": "stk",
        "key": "mango"
      },
      {
        "n": "Gulerødder",
        "q": 350,
        "u": "g",
        "key": "gulerod"
      },
      {
        "n": "Hvidkål, fintsnittet",
        "q": 250,
        "u": "g",
        "key": "hvidkaal"
      },
      {
        "n": "Jordnødder, usaltede",
        "q": 70,
        "u": "g",
        "key": null
      },
      {
        "n": "Frisk koriander",
        "q": 1,
        "u": "bundt",
        "key": null
      },
      {
        "n": "Limesaft",
        "q": 3,
        "u": "spsk",
        "key": null
      },
      {
        "n": "Sojasauce",
        "q": 2,
        "u": "spsk",
        "key": null
      },
      {
        "n": "Olivenolie",
        "q": 1.5,
        "u": "spsk",
        "key": null
      }
    ],
    "steps": [
      {
        "t": "Steg kyllingebrystet saftigt",
        "d": "Dup kyllingebrystet tørt, krydr med lidt salt og steg det i olivenolie ved jævn varme på begge sider, til det er gennemstegt. Lad kødet hvile på brættet.",
        "timerSec": 720
      },
      {
        "t": "Snit sprødt grønt og mango",
        "d": "Snit hvidkålen helt fint, skræl gulerødderne i lange bånd eller tændstikker, og skær mangoen i mundrette tern. Pluk korianderbladene groft.",
        "timerSec": 0
      },
      {
        "t": "Rist peanuts og rør dressing",
        "d": "Rist jordnødderne let på en tør pande, til de dufter, og hak dem groft. Pisk limesaft, sojasauce og lidt olivenolie sammen i en lille skål.",
        "dNoPeanuts": "Varm panden kort af og pisk en hurtig dressing af limesaft og olivenolie i en lille skål, smagt til med salt.",
        "timerSec": 180
      },
      {
        "t": "Skær ud og vend ved bordet",
        "d": "Skær kyllingen i skrå skiver, vend kål, gulerod og mango let med dressingen, og sæt koriander samt peanuts i skåle ved siden af.",
        "timerSec": 0
      }
    ],
    "tips": [
      "Tag en håndfuld kylling, mango og gulerod fra før dressingen vendes i, så børneportionen holdes helt mild."
    ]
  },
  "r-biksemad": {
    "servings": 4,
    "ingredients": [
      {
        "n": "Kartofler",
        "q": 1000,
        "u": "g",
        "key": "kartofler"
      },
      {
        "n": "Bacon i tern",
        "q": 200,
        "u": "g",
        "key": "bacon"
      },
      {
        "n": "Zittauerløg",
        "q": 2,
        "u": "stk",
        "key": null
      },
      {
        "n": "Spejlæg",
        "q": 4,
        "u": "stk",
        "key": null
      },
      {
        "n": "Syltede rødbeder",
        "q": 150,
        "u": "g",
        "key": null
      },
      {
        "n": "Purløg",
        "q": 0.5,
        "u": "bundt",
        "key": "purloeg"
      },
      {
        "n": "Olivenolie",
        "q": 2,
        "u": "spsk",
        "key": null
      }
    ],
    "steps": [
      {
        "t": "Forbered kartofler og løg",
        "d": "Skær kartoflerne i ensartede tern på cirka 1,5 cm og dup dem helt tørre i et rent viskestykke. Hak løgene groft.",
        "timerSec": 0
      },
      {
        "t": "Rist kartoflerne gyldne",
        "d": "Varm olivenolie på en bred pande og steg kartoffelternene ved god varme uden at vende for tit, så de får sprød skorpe på fladerne.",
        "timerSec": 600
      },
      {
        "t": "Vend bacon og løg med",
        "d": "Skru lidt ned, tilsæt bacontern og løg på panden og lad dem stege med, til løgene er bløde og søde og baconen er sprød.",
        "timerSec": 240
      },
      {
        "t": "Steg spejlæg og anret",
        "d": "Steg æggene på en separat pande, til hviderne har sat sig fast. Drys biksemaden med klippet purløg og servér med rødbeder ved siden af.",
        "dNoEgg": "Smag biksemaden til med salt og friskkværnet peber, drys med klippet purløg og servér rygende varm med syltede rødbeder ved siden af.",
        "timerSec": 0
      }
    ],
    "tips": [
      "Tørre kartoffeltern bruner langt bedre end våde — brug gerne restekartofler fra dagen før hvis du har dem."
    ]
  },
  "r-salsicciapasta": {
    "servings": 4,
    "ingredients": [
      {
        "n": "Pasta",
        "q": 400,
        "u": "g",
        "key": null
      },
      {
        "n": "Salsiccia",
        "q": 300,
        "u": "g",
        "key": "salsiccia"
      },
      {
        "n": "Rød peberfrugt",
        "q": 2,
        "u": "stk",
        "key": "peber"
      },
      {
        "n": "Fløde",
        "q": 250,
        "u": "ml",
        "key": "floede"
      },
      {
        "n": "Grana Padano",
        "q": 80,
        "u": "g",
        "key": "grana"
      },
      {
        "n": "Hvidløg",
        "q": 2,
        "u": "fed",
        "key": null
      },
      {
        "n": "Olivenolie",
        "q": 1.5,
        "u": "spsk",
        "key": null
      }
    ],
    "steps": [
      {
        "t": "Tril små kødboller",
        "d": "Klem farsen ud af salsicciapølserne og form den til små mundrette kødboller. Skær peberfrugten i strimler og hak hvidløget fint.",
        "timerSec": 0
      },
      {
        "t": "Brun kødboller og peberfrugt",
        "d": "Steg kødbollerne gyldne hele vejen rundt i olivenolie på en dyb pande. Tilsæt peberfrugt og hvidløg de sidste par minutter.",
        "timerSec": 360
      },
      {
        "t": "Kog pastaen al dente",
        "d": "Kog pastaen i rigeligt letsaltet vand og gem en kop af det stivelsesholdige pastavand, før du hælder resten fra.",
        "dNoGluten": "Varm panden videre ved lavt blus med lidt vand, så peberfrugt og kødboller bliver helt møre til servering.",
        "timerSec": 600
      },
      {
        "t": "Saml den cremede pande",
        "d": "Hæld fløde og lidt pastavand ved kødbollerne og lad sovsen simre let ind, til den hænger ved pastaen.",
        "dNoDairy": "Vend peberfrugt og kødboller med en øse kogevand og god olivenolie, så saften fra panden danner en let, blank sky.",
        "timerSec": 420
      },
      {
        "t": "Vend og servér",
        "d": "Vend pastaen i panden, tag børneportionen fra før ekstra peber, og riv Grana Padano over ved bordet.",
        "dNoDairy": "Vend det hele sammen i panden, tag børneportionen fra før ekstra sort peber, og servér straks.",
        "timerSec": 0
      }
    ],
    "tips": [
      "Pastavandet binder sovsen sammen, så du behøver mindre fløde for at få en blank overflade."
    ]
  },
  "r-fiskefrikadeller": {
    "servings": 4,
    "ingredients": [
      {
        "n": "Groft rørt torskefars",
        "q": 600,
        "u": "g",
        "key": null
      },
      {
        "n": "Kartofler",
        "q": 800,
        "u": "g",
        "key": "kartofler"
      },
      {
        "n": "Gulerødder",
        "q": 300,
        "u": "g",
        "key": "gulerod"
      },
      {
        "n": "Rugbrød i skiver",
        "q": 4,
        "u": "stk",
        "key": null
      },
      {
        "n": "Remoulade",
        "q": 120,
        "u": "g",
        "key": null
      },
      {
        "n": "Citronsaft",
        "q": 1.5,
        "u": "spsk",
        "key": null
      },
      {
        "n": "Purløg",
        "q": 0.5,
        "u": "bundt",
        "key": "purloeg"
      },
      {
        "n": "Olivenolie",
        "q": 2,
        "u": "spsk",
        "key": null
      }
    ],
    "steps": [
      {
        "t": "Sæt kartoflerne over",
        "d": "Skrub kartoflerne rene, dæk dem med vand og lidt salt i en gryde, og kog dem netop møre under låg.",
        "timerSec": 1080
      },
      {
        "t": "Gør gulerodsstave og bord klar",
        "d": "Skræl gulerødderne og skær dem i stave til gnavegrønt. Klip purløget og sæt remoulade samt rugbrød frem i små fade.",
        "timerSec": 0
      },
      {
        "t": "Steg små gyldne frikadeller",
        "d": "Form fiskefarsen med en våd spiseske til små frikadeller og steg dem i olivenolie ved middel varme i 4 minutter på hver side.",
        "timerSec": 480
      },
      {
        "t": "Dryp med citron og servér",
        "d": "Dryp de lune kartofler med lidt olivenolie og purløg, og servér frikadellerne med aftensmænd og gulerodsstave.",
        "timerSec": 0
      }
    ],
    "tips": [
      "Hold en kop koldt vand ved komfuret til skeen — så slipper farsen hver gang uden at klistre."
    ]
  },
  "r-linsecurry": {
    "servings": 4,
    "ingredients": [
      {
        "n": "Røde linser",
        "q": 300,
        "u": "g",
        "key": null
      },
      {
        "n": "Kokosmælk",
        "q": 400,
        "u": "ml",
        "key": null
      },
      {
        "n": "Jasminris",
        "q": 320,
        "u": "g",
        "key": null
      },
      {
        "n": "Gulerødder",
        "q": 350,
        "u": "g",
        "key": "gulerod"
      },
      {
        "n": "Hakkede tomater",
        "q": 400,
        "u": "g",
        "key": null
      },
      {
        "n": "Mild karry",
        "q": 2,
        "u": "tsk",
        "key": null
      },
      {
        "n": "Hvidløg",
        "q": 2,
        "u": "fed",
        "key": null
      },
      {
        "n": "Olivenolie",
        "q": 1.5,
        "u": "spsk",
        "key": null
      }
    ],
    "steps": [
      {
        "t": "Skyl linser og svits krydderier",
        "d": "Skyl de røde linser i koldt vand. Riv gulerødderne groft, hak hvidløget, og varm dem i olivenolie med mild karry i et minut.",
        "timerSec": 0
      },
      {
        "t": "Simr linsecurryen cremet",
        "d": "Vend linser, hakkede tomater, kokosmælk og 2 dl vand i gryden. Lad curryen simre stille uden låg og rør undervejs, til linserne er helt bløde.",
        "timerSec": 1080
      },
      {
        "t": "Kog risene sideløbende",
        "d": "Skyl jasminrisene og kog dem under tætsluttende låg ved lav varme, så de er luftige samtidig med curryen.",
        "timerSec": 720
      },
      {
        "t": "Tag børneportionen fra og smag til",
        "d": "Smag curryen til med salt, øs en mild portion op til barnet, og giv de voksnes skåle ekstra peber ved bordet.",
        "timerSec": 0
      }
    ],
    "tips": [
      "Curryen tykner hurtigt når den hviler — rør et skvæt varmt vand i ved genopvarmning dagen efter."
    ]
  }
};

export const ITEM_SWAPS: Record<string, IngredientSwapAlt[]> =
  {
  "kartofler": [
    {
      "n": "Søde kartofler",
      "delta": {
        "lidl": 4,
        "rema": 3.5,
        "kombi": 3.5
      }
    },
    {
      "n": "Knoldselleri i tern",
      "delta": {
        "lidl": -1,
        "rema": -2,
        "kombi": -1
      }
    },
    {
      "n": "Pastinakker",
      "delta": {
        "lidl": 2,
        "rema": 1.5,
        "kombi": 1.5
      }
    }
  ],
  "porrer": [
    {
      "n": "Forårsløg",
      "delta": {
        "lidl": -2,
        "rema": -1,
        "kombi": -1
      }
    },
    {
      "n": "Zittauerløg",
      "delta": {
        "lidl": -4,
        "rema": -3.5,
        "kombi": -3.5
      }
    },
    {
      "n": "Fennikel",
      "delta": {
        "lidl": 3,
        "rema": 4,
        "kombi": 3
      }
    }
  ],
  "mango": [
    {
      "n": "Frisk ananas",
      "delta": {
        "lidl": 4,
        "rema": 6.65,
        "kombi": 4
      }
    },
    {
      "n": "Modne pærer i tern",
      "delta": {
        "lidl": -2,
        "rema": -1.5,
        "kombi": -1.5
      }
    },
    {
      "n": "Danske æbler i både",
      "delta": {
        "lidl": -3,
        "rema": -1.35,
        "kombi": -1.35
      }
    }
  ],
  "purloeg": [
    {
      "n": "Bredbladet persille",
      "delta": {
        "lidl": 1,
        "rema": -2,
        "kombi": 1
      }
    },
    {
      "n": "Forårsløg i tynde ringe",
      "delta": {
        "lidl": 2,
        "rema": -1,
        "kombi": 2
      }
    },
    {
      "n": "Frisk dild",
      "delta": {
        "lidl": 1.5,
        "rema": -1.5,
        "kombi": 1.5
      }
    }
  ],
  "hvidkaal": [
    {
      "n": "Spidskål, fintsnittet",
      "delta": {
        "lidl": 3,
        "rema": 2,
        "kombi": 3
      }
    },
    {
      "n": "Rødkål, fintsnittet",
      "delta": {
        "lidl": 1,
        "rema": 0.5,
        "kombi": 1
      }
    },
    {
      "n": "Hjertesalat",
      "delta": {
        "lidl": 4,
        "rema": 3,
        "kombi": 4
      }
    }
  ],
  "peber": [
    {
      "n": "Gul peberfrugt",
      "delta": {
        "lidl": 1,
        "rema": 0.5,
        "kombi": 1
      }
    },
    {
      "n": "Squash i halvmåner",
      "delta": {
        "lidl": 2,
        "rema": 1.25,
        "kombi": 2
      }
    },
    {
      "n": "Cherrytomater",
      "delta": {
        "lidl": 3.95,
        "rema": 3.2,
        "kombi": 3.95
      }
    }
  ],
  "rosmarin": [
    {
      "n": "Frisk timian",
      "delta": {
        "lidl": 0,
        "rema": 0,
        "kombi": 0
      }
    },
    {
      "n": "Frisk salvie",
      "delta": {
        "lidl": 1.5,
        "rema": 1,
        "kombi": 1.5
      }
    },
    {
      "n": "Tørret rosmarin",
      "pantry": true,
      "delta": {
        "lidl": -3.5,
        "rema": -5,
        "kombi": -3.5
      }
    }
  ],
  "gulerod": [
    {
      "n": "Pastinakker",
      "delta": {
        "lidl": 3.5,
        "rema": 3,
        "kombi": 3.5
      }
    },
    {
      "n": "Rødbeder",
      "delta": {
        "lidl": 1.5,
        "rema": 1,
        "kombi": 1.5
      }
    },
    {
      "n": "Knoldselleri i stave",
      "delta": {
        "lidl": 2.5,
        "rema": 2,
        "kombi": 2.5
      }
    }
  ],
  "kylling": [
    {
      "n": "Kyllingeoverlår",
      "delta": {
        "lidl": -6,
        "rema": -4,
        "kombi": -4
      }
    },
    {
      "n": "Kalkunbryst",
      "delta": {
        "lidl": 8,
        "rema": 10,
        "kombi": 8
      }
    },
    {
      "n": "Blomkål i tykke skiver",
      "delta": {
        "lidl": -22,
        "rema": -19,
        "kombi": -20
      }
    }
  ],
  "bryst": [
    {
      "n": "Kyllingeinderfilet",
      "delta": {
        "lidl": 3,
        "rema": -5,
        "kombi": 3
      }
    },
    {
      "n": "Kalkunstrimler",
      "delta": {
        "lidl": 4,
        "rema": -3,
        "kombi": 4
      }
    },
    {
      "n": "Kikærter, ristede",
      "delta": {
        "lidl": -18,
        "rema": -24,
        "kombi": -18
      }
    }
  ],
  "salsiccia": [
    {
      "n": "Krydrede svinekødboller",
      "delta": {
        "lidl": -4,
        "rema": -8,
        "kombi": -4
      }
    },
    {
      "n": "Kyllingepølse med urter",
      "delta": {
        "lidl": -3,
        "rema": -7,
        "kombi": -3
      }
    },
    {
      "n": "Brunede champignon",
      "delta": {
        "lidl": -9,
        "rema": -15,
        "kombi": -9
      }
    }
  ],
  "bacon": [
    {
      "n": "Kalkunbacon i tern",
      "delta": {
        "lidl": 2,
        "rema": -1,
        "kombi": 2
      }
    },
    {
      "n": "Røget skinke i strimler",
      "delta": {
        "lidl": 1.5,
        "rema": -1.5,
        "kombi": 1.5
      }
    },
    {
      "n": "Ristede græskarkerner",
      "delta": {
        "lidl": -4,
        "rema": -7,
        "kombi": -4
      }
    }
  ],
  "floede": [
    {
      "n": "Madlavningsfløde 18 %",
      "delta": {
        "lidl": -3.3,
        "rema": -4,
        "kombi": -3.3
      }
    },
    {
      "n": "Creme fraiche 18 %",
      "delta": {
        "lidl": -1.8,
        "rema": -2.5,
        "kombi": -1.8
      }
    },
    {
      "n": "Havrefløde (plantebaseret)",
      "delta": {
        "lidl": 2.15,
        "rema": 1,
        "kombi": 2.15
      }
    }
  ],
  "grana": [
    {
      "n": "Vesterhavsost, revet",
      "delta": {
        "lidl": 3,
        "rema": 4.8,
        "kombi": 4.8
      }
    },
    {
      "n": "Pecorino Romano",
      "delta": {
        "lidl": 4,
        "rema": 5.8,
        "kombi": 5.8
      }
    },
    {
      "n": "Ristede solsikkekerner",
      "delta": {
        "lidl": -10.95,
        "rema": -9.15,
        "kombi": -9.15
      }
    }
  ]
};

export function detectIngredientAllergens(
  ing: { n?: string | null; key?: string | null } | null | undefined,
): string[] {
  const out: string[] = [];
  const name = String((ing && ing.n) || '').toLowerCase();
  const key = (ing && ing.key) || '';
  if (
    !/kokosmælk/.test(name) &&
    !/plantebaseret|havrefløde/.test(name) &&
    (key === 'floede' ||
      key === 'grana' ||
      /(fløde|smør|\bmælk\b|kærnemælk|yoghurt|\bost\b|mozzarella|parmesan|grana|feta|cheddar|pecorino|creme fraiche|béchamel)/.test(
        name,
      ))
  ) {
    out.push('Mælk');
  }
  if (/(^|[^a-zæøå])(æg|spejlæg|æggeblomme|remoulade|mayo|mayonnaise)($|[^a-zæøå])/.test(name)) {
    out.push('Æg');
  }
  if (
    /(^|[^a-zæøå])(pasta|rigatoni|spaghetti|hvedemel|\bmel\b|rugbrød|brød|fladbrød|naan|pita|tortilla|nudler|rasp|ostemadder|aftensmænd|croutoner)($|[^a-zæøå])/.test(
      name,
    )
  ) {
    out.push('Gluten');
  }
  if (!/(jordnød|peanut)/.test(name) && /(hasselnød|valnød|mandler|mandel|cashew|pinjekerner|\bnødder\b)/.test(name)) {
    out.push('Nødder');
  }
  if (/(jordnød|peanut)/.test(name)) {
    out.push('Jordnødder');
  }
  if (/(fisk|torsk|laks|makrel|rødspætte|sej|ansjos)/.test(name)) {
    out.push('Fisk');
  }
  if (/(reje|rejer|skaldyr|musling|krabbe|hummer)/.test(name)) {
    out.push('Skaldyr');
  }
  if (/(soja|tofu|edamame|tamari)/.test(name)) {
    out.push('Soja');
  }
  return out;
}

export function applyAllergenFilter(raw: RawExampleDraft, activeAllergens: string[]): RecipeDraft {
  const chosen = Array.isArray(activeAllergens) ? activeAllergens : [];
  const chosenLower = chosen.map((a) => String(a).toLowerCase());
  const kept: DraftIngredient[] = [];
  const removed: RemovedIngredient[] = [];
  const presentSet: Record<string, boolean> = {};
  (raw.ingredients || []).forEach((ing) => {
    const copy: DraftIngredient = { n: ing.n, q: ing.q, u: ing.u, key: ing.key || null };
    if (ing.pantry) copy.pantry = true;
    const tags = detectIngredientAllergens(copy);
    const hit = tags.find((tag) => chosenLower.includes(tag.toLowerCase())) ?? null;
    if (hit) {
      removed.push({ n: copy.n, allergen: hit });
    } else {
      kept.push(copy);
      tags.forEach((t) => {
        presentSet[t] = true;
      });
    }
  });
  const removedSet: Record<string, boolean> = {};
  removed.forEach((r) => {
    removedSet[r.allergen] = true;
  });
  const steps = (raw.steps || []).map((s) => {
    let desc = s.d;
    if (removedSet['Mælk'] && s.dNoDairy) desc = s.dNoDairy;
    else if (removedSet['Jordnødder'] && s.dNoPeanuts) desc = s.dNoPeanuts;
    else if (removedSet['Æg'] && s.dNoEgg) desc = s.dNoEgg;
    else if (removedSet['Gluten'] && s.dNoGluten) desc = s.dNoGluten;
    return { t: s.t, d: desc, timerSec: Number(s.timerSec) || 0 };
  });
  return {
    servings: Number(raw.servings) || 4,
    ingredients: kept,
    steps,
    tips: (raw.tips || []).slice(),
    allergens: Object.keys(presentSet),
    removed,
  };
}

export function recipeDraft(
  id: string | null | undefined,
  opts?: { allergens?: string[] },
): RecipeDraft | null {
  if (!id) return null;
  const tpl = EXAMPLE_DRAFTS[id];
  if (!tpl) return null;
  const active = opts && opts.allergens != null ? opts.allergens : [];
  return applyAllergenFilter(tpl, active);
}

export function hasExampleDraft(id: string | null | undefined): boolean {
  return Boolean(id && EXAMPLE_DRAFTS[id]);
}

export function parseItemQty(qtyStr: string | null | undefined): { q: number; u: string } {
  const m = String(qtyStr || '')
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) return { q: 1, u: 'stk' };
  let num = Number(m[1].replace(',', '.')) || 1;
  let u = (m[2] || 'stk').trim();
  if (u === 'kg') {
    num = num * 1000;
    u = 'g';
  } else if (u === 'l') {
    num = num * 1000;
    u = 'ml';
  } else if (u === 'dl') {
    num = num * 100;
    u = 'ml';
  }
  return { q: num, u: u || 'stk' };
}

/* Used only when a user clicks "Skriv opskriften" on one of the 42 non-example foundation dishes. */
export function synthesizeDraft(
  id: string | null | undefined,
  opts?: { allergens?: string[]; own?: Recipe[] },
): RecipeDraft | null {
  if (!id) return null;
  const ex = recipeDraft(id, opts);
  if (ex) return ex;
  const rec = recipeById(id, (opts && opts.own) || []);
  if (!rec) return null;
  const ings: DraftIngredient[] = [];
  (rec.offers || []).forEach((itemId) => {
    const it = itemById(itemId);
    if (!it) return;
    const pq = parseItemQty(it.qty);
    ings.push({ n: it.name, q: pq.q, u: pq.u, key: it.id });
  });
  if (rec.ing && rec.ing.length) {
    rec.ing.forEach((ci) => {
      const pq = parseItemQty(ci.qty);
      ings.push({ n: ci.name, q: pq.q, u: pq.u, key: null });
    });
  }
  ings.push({ n: 'Hvidløg', q: 2, u: 'fed', key: null });
  ings.push({ n: 'Olivenolie', q: 2, u: 'spsk', key: null });
  const extraNames: DraftIngredient[] = [
    { n: 'Zittauerløg', q: 2, u: 'stk', key: null },
    { n: 'Citronsaft', q: 1.5, u: 'spsk', key: null },
    { n: 'Grøntsagsbouillon', q: 400, u: 'ml', key: null },
  ];
  while (ings.length < 5) {
    ings.push(extraNames[ings.length % extraNames.length]);
  }
  const cookSec = Math.max(300, Math.round(((rec.minutes || 30) * 0.45) / 5) * 300);
  const raw: RawExampleDraft = {
    servings: rec.servings || 4,
    ingredients: ings.slice(0, 8),
    steps: [
      {
        t: 'Forbered råvarerne',
        d: 'Skyl og klargør grøntsagerne og mål de øvrige råvarer op på køkkenbordet, så alt er klar ved komfuret.',
        timerSec: 0,
      },
      {
        t: 'Tilbered hovedelementet',
        d:
          'Varm olivenolie op og tilbered hovedråvarerne til ' +
          rec.name.split(' med ')[0].toLowerCase() +
          ' ved jævn varme under omrøring.',
        timerSec: cookSec,
      },
      {
        t: 'Smag til og anret',
        d: 'Tilpas krydringen med salt og peber, tag børneportionen fra som aftalt, og servér ved bordet.',
        timerSec: 0,
      },
    ],
    tips: [rec.kid || 'Tilpas krydringen ved bordet, så alle i husstanden kan være med.'],
  };
  const active = opts && opts.allergens != null ? opts.allergens : [];
  return applyAllergenFilter(raw, active);
}

export function householdSize(setup: Setup): number {
  const n = (Number(setup.adults) || 2) + (Number(setup.kids) || 0);
  return Math.max(1, Math.min(8, n));
}

export function scaleQty(q: number, u: string, portions: number, baseServings: number): number {
  const base = Number(baseServings) || 4;
  const p = Math.max(1, Math.min(8, Number(portions) || base));
  const raw = ((Number(q) || 0) * p) / base;
  const unit = String(u || '').toLowerCase();
  if (unit === 'g' || unit === 'ml') {
    return Math.max(5, Math.round(raw / 5) * 5);
  }
  return Math.max(0.5, Math.round(raw * 2) / 2);
}

export function fmtQty(q: number, u?: string): string {
  const s = (Math.round(Number(q) * 10) / 10).toString().replace('.', ',');
  return u ? s + ' ' + u : s;
}

export function recipePortionPrice(rec: Recipe | null | undefined, store?: StoreKey): number {
  if (!rec || !rec.base) return 0;
  const storeKey = store || 'lidl';
  const baseServ = Number(rec.servings) || 4;
  return round2((rec.base[storeKey] || 0) / baseServ);
}

export function recipeTotalPrice(
  rec: Recipe | null | undefined,
  portions: number,
  swapBaseDelta: number,
  store?: StoreKey,
): number {
  if (!rec || !rec.base) return 0;
  const storeKey = store || 'lidl';
  const baseServ = Number(rec.servings) || 4;
  const p = Math.max(1, Math.min(8, Number(portions) || baseServ));
  const baseSum = (rec.base[storeKey] || 0) + (Number(swapBaseDelta) || 0);
  return round2(Math.max(0, (baseSum * p) / baseServ));
}

export function ingredientStatus(
  ing: DraftIngredient | null | undefined,
  state: WeekState,
): IngredientStatus {
  const name = String((ing && ing.n) || '').toLowerCase();
  const key = (ing && ing.key) || null;
  if (ing && ing.pantry) {
    return { code: 'home', label: 'har hjemme', icon: 'check' };
  }
  if (PANTRY.some((p) => name.includes(p.toLowerCase()))) {
    return { code: 'home', label: 'har hjemme', icon: 'check' };
  }
  if (!isNew(state)) {
    if (key && itemById(key)) {
      return { code: 'list', label: 'på listen', icon: 'dot' };
    }
    if ((state.extra || []).some((extra) => String(extra.name || '').toLowerCase() === name)) {
      return { code: 'list', label: 'på listen', icon: 'dot' };
    }
  }
  return { code: 'missing', label: 'mangler', icon: 'missing' };
}

export function ingredientSwaps(key: string | null | undefined): IngredientSwapAlt[] {
  if (!key || !ITEM_SWAPS[key]) return [];
  return ITEM_SWAPS[key].map((s) => ({
    n: s.n,
    pantry: Boolean(s.pantry),
    delta: { lidl: s.delta.lidl, rema: s.delta.rema, kombi: s.delta.kombi },
  }));
}

export function allergenNoticeText(removed: RemovedIngredient[] | null | undefined): string {
  if (!removed || !removed.length) return '';
  const unique = (values: string[]): string[] => [...new Set(values.filter(Boolean))];
  const names = unique(removed.map((r) => String(r.n || '').toLowerCase()));
  const allergens = unique(removed.map((r) => String(r.allergen || '').toLowerCase()));
  const joinDa = (arr: string[]): string => {
    if (arr.length <= 1) return arr[0] || '';
    return arr.slice(0, -1).join(', ') + ' og ' + arr[arr.length - 1];
  };
  const alWord = allergens.length > 1 ? ' er husstandens allergener' : ' er husstandens allergen';
  return 'Fjernet: ' + joinDa(names) + ' — ' + joinDa(allergens) + alWord + '. Trinnene er skrevet uden.';
}

export function foundationIngredients(rec: Recipe | null | undefined): DraftIngredient[] {
  if (!rec) return [];
  const list: DraftIngredient[] = [];
  (rec.offers || []).forEach((itemId) => {
    const it = itemById(itemId);
    if (!it) return;
    const pq = parseItemQty(it.qty);
    list.push({ n: it.name, q: pq.q, u: pq.u, key: it.id });
  });
  if (rec.ing && rec.ing.length) {
    rec.ing.forEach((ci) => {
      const pq = parseItemQty(ci.qty);
      list.push({ n: ci.name, q: pq.q, u: pq.u, key: null });
    });
  }
  if (!list.length) {
    list.push({ n: 'Olivenolie', q: 2, u: 'spsk', key: null });
    list.push({ n: 'Hvidløg', q: 2, u: 'fed', key: null });
    list.push({ n: 'Salt & peber', q: 1, u: 'tsk', key: null });
  }
  return list;
}

export function weekContextStats(state: WeekState, setup: Setup): WeekContextStats {
  const adults = Number(setup.adults) || 2;
  const kids = Number(setup.kids) || 0;
  const houseShort =
    adults +
    (adults === 1 ? ' voksen' : ' voksne') +
    (kids ? ' + ' + kids + (kids === 1 ? ' barn' : ' børn') : '');
  const pantryCount = PANTRY.length;
  const listCount = isNew(state) ? 0 : ITEMS.length + ((state.extra && state.extra.length) || 0);
  const offerCount = flyersLive(state)
    ? ITEMS.filter((it) => it.tag === 'AVISTILBUD' || it.tag === 'PRISBOG').length
    : 0;
  return {
    adults,
    kids,
    houseShort,
    pantryCount,
    listCount,
    offerCount,
    summary:
      houseShort +
      ' · ' +
      pantryCount +
      ' varer hjemme · ' +
      listCount +
      ' varer på listen · ' +
      offerCount +
      ' tilbud i denne uge',
  };
}
