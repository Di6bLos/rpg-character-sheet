# Portrait QC checklist

Check every new or redone portrait on a contact sheet. Flag it if any line fails.

## Defects

| Defect           | What it looks like                                                                                                                                                             | Fix                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text             | Captions, the monster's name, ability names ("DRAG BELOW", "Tear Asunder", "Hatch Brood"), a book-style title block, fake writing on a blade                                   | Redo. If an ability name showed up, check `GEAR` didn't let a name through: names must never reach the prompt                                      |
| Frame            | A border, mat, card, parchment edge, rounded corners, plain white or cream background, heavy vignette                                                                          | The script's `unframe` trims flat edges on all four sides. For what it misses (paint not reaching one corner), crop by hand (see SKILL.md) or redo |
| Anatomy          | Missing wings or legs, half a body, extra or fused limbs, a weapon held by the blade, objects floating with no reason (the first roc: no wings or talons, leaning on a pillar) | Redo; add a `LOOKS` entry that says "shown whole" and lists the parts                                                                              |
| Wrong creature   | It isn't what the name or type says (the first basilisk was an armored lizard-man; the worg was a werewolf; the ettercap was a drider)                                         | Add a `LOOKS` entry, redo                                                                                                                          |
| Armor on a beast | Plate or harness on an animal, ooze or monster                                                                                                                                 | The prompt no longer sends the armor rating; if it still happens, add "no armor" to its `LOOKS` entry                                              |
| Limbs on an ooze | Arms, hands or a face on an ooze or jelly                                                                                                                                      | `LOOKS` entry: "amorphous … no face, no limbs, no hands"                                                                                           |
| Family mix-up    | Two families look alike (the first kobolds looked like the goblins beside them)                                                                                                | `LOOKS` entries with what tells them apart (kobold: scales, snout, tail, no big ears)                                                              |
| Off style        | Flat or cartoon, a photo, or a white studio background unlike the rest                                                                                                         | Redo                                                                                                                                               |

## Is it the right creature?

- **A classic creature** (the name is a known D&D/fantasy monster: basilisk, roc, umber hulk,
  glabrezu…): web-search its appearance and compare the main features (legs, head, wings,
  signature parts). Fan wikis, Archives of Nethys, AideDD and Roll20 describe them. Read
  the descriptions; don't copy anyone's art into `style-refs/`.
- **A Nimble original or named legendary monster** (Duskprowler, Gloomwing, Caerys): there is
  nothing online. Compare against its stat block in `data/nimble/bestiary.ts` instead: `type`
  (Owlbear, Rot Dragon, Vampire Lord…), `creatureType`, size, and what its abilities do.
- A named monster whose `type` is a classic creature (Ravager of the Lowlands is a Manticore,
  Grimbeak an Owlbear) is checked as that creature.

## Report

For each flagged portrait: file, the defect from the table, and one line on why (what's
wrong, what it should look like). Group as "redo", "frame only" and "worth a look". Cite the
web pages used for the classic creatures.
