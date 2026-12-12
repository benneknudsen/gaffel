// Dish illustration motifs and name rules ported verbatim from design/reference/index.html.
export const MOTIFS: Record<string, string> = {
  "pizza": "<path d=\"M98 51A42 25 0 1 0 85 80L60 60Z\"/><path d=\"M91 53A34 20 0 1 0 80 75\"/><path d=\"M18 60v5c0 14 19 25 42 25 10 0 19-2 26-6v-4\"/><path d=\"M68 63L103 55A42 25 0 0 1 92 83Z\"/><path d=\"M95 57A34 20 0 0 1 86 78\"/><path d=\"M60 60L33 43M60 60L24 70M60 60L58 85\"/><ellipse cx=\"44\" cy=\"54\" rx=\"4.5\" ry=\"2.8\"/><ellipse cx=\"64\" cy=\"46\" rx=\"4.5\" ry=\"2.8\"/><ellipse cx=\"47\" cy=\"71\" rx=\"4.5\" ry=\"2.8\"/><ellipse cx=\"83\" cy=\"69\" rx=\"4.2\" ry=\"2.6\"/>",
  "suppe": "<ellipse cx=\"60\" cy=\"49\" rx=\"38\" ry=\"20\"/><path d=\"M22 49c0 25 16 40 38 40s38-15 38-40\"/><path d=\"M44 88c5 4 27 4 32 0\"/><path d=\"M27 52c8-9 58-9 66 0\"/><path d=\"M40 53c7-3 15-3 22 0\"/><ellipse cx=\"49\" cy=\"57\" rx=\"4\" ry=\"2.2\"/><ellipse cx=\"61\" cy=\"58\" rx=\"3.2\" ry=\"1.8\"/><path d=\"M72 49L98 27c2-2 5 1 3 3L79 52\"/>",
  "salat": "<path d=\"M19 57c0 24 18 36 41 36s41-12 41-36\"/><path d=\"M19 57c8 11 74 11 82 0\"/><path d=\"M19 57c3-7 9-12 17-15M84 42c8 3 14 8 17 15\"/><path d=\"M32 56c-2-15 8-25 22-24 6 6 8 15 6 25\"/><path d=\"M44 37l4 17\"/><path d=\"M56 57c2-16 14-24 27-20 4 8 3 16-2 22\"/><path d=\"M71 42l-4 14\"/><path d=\"M34 61c8-7 20-8 29-2\"/><ellipse cx=\"45\" cy=\"59\" rx=\"5.5\" ry=\"3.4\"/><ellipse cx=\"73\" cy=\"57\" rx=\"5.5\" ry=\"3.4\"/><path d=\"M78 38l16-14M85 41l15-11\"/>",
  "pasta": "<ellipse cx=\"60\" cy=\"60\" rx=\"42\" ry=\"24\"/><path d=\"M19 63c3 18 20 29 41 29s38-11 41-29\"/><ellipse cx=\"60\" cy=\"60\" rx=\"28\" ry=\"15\"/><path d=\"M38 61c4-10 18-13 28-8 9 4 15 1 16-4\"/><path d=\"M36 66c8 6 22 6 32 1 8-4 14-2 16 1\"/><path d=\"M44 55c7-4 17-4 24 1\"/><ellipse cx=\"51\" cy=\"59\" rx=\"4.2\" ry=\"2.8\"/><ellipse cx=\"67\" cy=\"62\" rx=\"4.2\" ry=\"2.8\"/><ellipse cx=\"60\" cy=\"52\" rx=\"3.8\" ry=\"2.5\"/><path d=\"M79 44l18-17M84 32l4 4M88 28l4 4M92 24l4 4\"/>",
  "fisk": "<ellipse cx=\"60\" cy=\"61\" rx=\"42\" ry=\"25\"/><path d=\"M20 66c6 15 21 25 40 25s34-10 40-25\"/><path d=\"M27 61c10-16 36-17 55-3-16 15-42 16-55 3Z\"/><path d=\"M82 58l14-9-3 10 4 9-15-10\"/><path d=\"M43 52c-2 6-2 12 0 18\"/><path d=\"M53 50c-2 7-2 14 0 21M63 51c-2 6-2 13 0 19\"/><path d=\"M47 47c6-4 13-4 19 0\"/><ellipse cx=\"40\" cy=\"76\" rx=\"6\" ry=\"3.5\"/><path d=\"M36 76h8M40 73v6\"/><ellipse cx=\"77\" cy=\"46\" rx=\"5.5\" ry=\"3.2\"/>",
  "kød": "<path d=\"M26 42h68c5 0 8 3 8 8v20c0 5-3 8-8 8H26c-5 0-8-3-8-8V50c0-5 3-8 8-8Z\"/><path d=\"M18 70v6c0 6 4 10 10 10h64c6 0 10-4 10-10v-6\"/><path d=\"M18 55h-4c-2 0-2 8 0 8h4M102 55h4c2 0 2 8 0 8h-4\"/><path d=\"M35 61c0-11 11-16 25-16 15 0 25 6 25 15 0 9-11 14-26 14-14 0-24-5-24-13Z\"/><path d=\"M48 48l10 10M58 47l10 10M68 49l8 8\"/><ellipse cx=\"34\" cy=\"70\" rx=\"5\" ry=\"3.2\"/><ellipse cx=\"86\" cy=\"69\" rx=\"5\" ry=\"3.2\"/><path d=\"M77 49l13-7M82 47l2-4M86 45l2-4\"/>",
  "rulle": "<ellipse cx=\"56\" cy=\"65\" rx=\"38\" ry=\"23\"/><path d=\"M20 70c6 13 19 21 36 21s30-8 36-21\"/><path d=\"M29 58l32-16c5-2 11 2 13 8s0 12-5 14L37 80\"/><ellipse cx=\"33\" cy=\"69\" rx=\"6.5\" ry=\"11\" transform=\"rotate(-24 33 69)\"/><path d=\"M31 65c2-1 4 1 5 4s0 5-2 6\"/><path d=\"M49 69l29-14c5-2 10 2 12 7s0 11-5 13L56 89\"/><ellipse cx=\"52\" cy=\"79\" rx=\"6\" ry=\"10\" transform=\"rotate(-24 52 79)\"/><path d=\"M50 75c2-1 4 1 5 4s0 5-2 5\"/><ellipse cx=\"90\" cy=\"39\" rx=\"12\" ry=\"7\"/><path d=\"M78 39c0 8 5 13 12 13s12-5 12-13\"/><path d=\"M84 39c4 2 8 2 12 0\"/>",
  "brød": "<path d=\"M18 68c0 14 19 24 42 24s42-10 42-24\"/><path d=\"M18 68c0-6 5-12 13-16M89 52c8 4 13 10 13 16\"/><path d=\"M31 55c0-19 13-27 29-27s29 8 29 27c-10 5-48 5-58 0Z\"/><path d=\"M48 37l4 2M60 34l4 1M70 38l4-1\"/><path d=\"M28 60c6 4 12-3 18 1s12-3 18 1 12-3 18 1 8-2 10-3\"/><path d=\"M30 66c10 5 50 5 60 0\"/><path d=\"M31 67v5c0 7 13 12 29 12s29-5 29-12v-5\"/>",
  "grønt": "<ellipse cx=\"60\" cy=\"54\" rx=\"37\" ry=\"20\"/><path d=\"M23 54c0 24 16 37 37 37s37-13 37-37\"/><path d=\"M23 52h-5c-2 0-2 8 0 8h5M97 52h5c2 0 2 8 0 8h-5\"/><path d=\"M36 55c3-10 13-14 23-10-2 9-11 14-23 10Z\"/><path d=\"M40 54l14-6\"/><path d=\"M62 59c4-10 15-13 24-7-4 9-14 12-24 7Z\"/><path d=\"M66 58l14-4\"/><ellipse cx=\"48\" cy=\"63\" rx=\"4.5\" ry=\"2.8\"/><ellipse cx=\"59\" cy=\"49\" rx=\"3.8\" ry=\"2.4\"/><ellipse cx=\"73\" cy=\"48\" rx=\"3.8\" ry=\"2.4\"/>",
  "dessert": "<path d=\"M18 67c0 14 19 25 42 25s42-11 42-25\"/><path d=\"M18 67c0-8 7-15 18-19M85 49c10 4 17 11 17 18\"/><path d=\"M34 55l42-18c6 6 9 12 9 19l-51 12Z\"/><path d=\"M34 55v16l51 10V56\"/><path d=\"M34 61l51 10M34 66l51 10\"/><ellipse cx=\"62\" cy=\"43\" rx=\"5.5\" ry=\"4\"/><path d=\"M62 39c2-4 5-6 8-6\"/><path d=\"M77 83l19-9M91 73l4 3M94 71l4 3\"/>",
  "tallerken": "<ellipse cx=\"60\" cy=\"60\" rx=\"34\" ry=\"22\"/><ellipse cx=\"60\" cy=\"60\" rx=\"22\" ry=\"13.5\"/><path d=\"M29 69c6 10 18 16 31 16s25-6 31-16\"/><path d=\"M18 37v46M14 37v11c0 4 4 6 4 6M22 37v11c0 4-4 6-4 6\"/><path d=\"M101 37v46M101 37c4 4 4 18 0 24\"/>"
};

export const ART_RULES: Array<[string, RegExp]> = [
  ["pizza", /pizza|focc?acia|calzone/],
  ["suppe", /suppe/],
  ["rulle", /rulle|wrap|burrito|taco/],
  ["pasta", /pasta|spaghetti|lasagne/],
  ["brød", /burger|sandwich|toast|brød/],
  ["salat", /salat/],
  ["fisk", /fiskefrikadel|fisk|laks|torsk/],
  ["kød", /kylling|kød|bøf|salsiccia|frikadel|pølse/],
  ["grønt", /linse|bønne|kål|rodfrugt|grøntsag/],
  ["dessert", /kage|dessert|(?:^|[^a-zæøå])is(?:$|[^a-zæøå])/],
];

export function artKey(name: string | null | undefined): string {
  const s = String(name || '').toLowerCase();
  const head = s.split(' med ')[0];
  for (const [key, rule] of ART_RULES) if (rule.test(head)) return key;
  for (const [key, rule] of ART_RULES) if (rule.test(s)) return key;
  return 'tallerken';
}

export function artFor(name: string | null | undefined): string {
  return MOTIFS[artKey(name)] || MOTIFS.tallerken;
}
