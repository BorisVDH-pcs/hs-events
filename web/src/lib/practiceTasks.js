// The made-up tasks of the practice games. Region Bingo has its own, region by
// region; the other games deal theirs from all of them together.

const drops = (...labels) => labels.map((label) => ({ label }));

// region -> [task, icon, points, what it asks]. What it asks is a number of
// screenshots, or one of the other rules a tile can have, so that each of them
// is somewhere on the map. Sizes differ on purpose: the Wilderness is short of
// content, as the clan said it would be.
export const REGION_TASKS = {
  misthalin: [
    ['Kill the Giant Mole', 'giant_mole', 3, 2],
    ['Catch 50 shrimps at Draynor', 'fishing_skill', 1, 1],
    ['Varrock easy diary', 'antique_lamp', 2, 1],
    ['Obor kill', 'obor', 1, 1],
    ['Stronghold of Security boots', 'mouldy_doll', 2, 1]],
  asgarnia: [
    ['Kill a Black Knight Titan', 'black_knight_titan', 2, 1],
    ['Craft 100 air runes', 'runecraft_skill', 1, 1],
    ['Bryophyta kill', 'bryophyta', 3, 1],
    ['Win a game in the Burthorpe games room', 'last_man_standing', 1, 1],
    ['10 dragon bones in Taverley', 'prayer_skill', 2, 2]],
  kandarin: [
    ['20 laps of the Seers rooftop', 'agility_skill', 2, 1],
    ['Barbarian Assault: a gamble', 'penance_queen', 3, 1],
    ['Catch a shark at Catherby', 'big_shark', 1, 1],
    ['Kraken kill', 'kraken', 4, 2],
    ['Thermonuclear smoke devil kill', 'thermonuclear_smoke_devil', 3, 1],
    ['Make a gnome cocktail', 'cooking_skill', 1, 1]],
  fremennik: [
    ['A ring from each Dagannoth King', 'dagannoth_rex', 5,
      { completion: 'each_set', options: drops('Berserker ring', 'Archers ring', 'Seers ring') }],
    ['Catch a sapphire glacialis', 'hunter_skill', 1, 1],
    ['Unlock the Lunar spellbook', 'magic_skill', 2, 1],
    ['Vorkath kill', 'vorkath', 4, 2]],
  wilderness: [
    ['10m in Wilderness loot', 'callisto', 4, { completion: 'value', required_evidence: 100 }],
    ['Lap of the Wilderness agility course', 'agility_skill', 1, 1],
    ['Mage Arena cape', 'team_cape_i', 2, 1]],
  morytania: [
    ['Helm and weapon of one Barrows brother', 'dharok_the_wretched', 4,
      { completion: 'one_set',
        options: [
          { label: "Dharok's helm", grp: 'Dharok' }, { label: "Dharok's greataxe", grp: 'Dharok' },
          { label: "Ahrim's hood", grp: 'Ahrim' }, { label: "Ahrim's staff", grp: 'Ahrim' }] }],
    ['Hallowed Sepulchre floor 3', 'ring_of_endurance', 3, 1],
    ['20 gargoyles in the Slayer Tower', 'slayer_skill', 2, 1],
    ['Theatre of Blood completion', 'verzik_vitur', 5, 1],
    ['30 Mort Myre fungi', 'herblore_skill', 1, 1]],
  desert: [
    ['Kalphite Queen kill', 'kalphite_queen', 4, 1],
    ["Pharaoh's sceptre", 'pharaohs_sceptre', 5, 1],
    ['Buy a waterskin in Nardah', 'coins', 1, 1],
    ['50 desert lizards', 'slayer_skill', 1, 1]],
  karamja: [
    ['Fire cape', 'tztok_jad', 5, 1],
    ['20 Brimhaven agility tickets', 'agility_skill', 2, 1],
    ['Cook a karambwan', 'cooking_skill', 1, 1],
    ['TzHaar-Ket-Rak challenge 1', 'obsidian_platebody', 3, 1]],
  tirannwn: [
    ['Zulrah kill', 'zulrah', 4, 1],
    ['Complete the Gauntlet', 'crystalline_hunllef', 4, 1],
    ['5 crystal shards', 'enhanced_crystal_teleport_seed', 1, 1]],
  kourend: [
    ['Wintertodt crate', 'firemaking_skill', 1, 1],
    ['3 points of Chambers drops', 'great_olm', 5,
      { required_evidence: 3,
        options: [{ label: 'Prayer scroll', points: 1 }, { label: 'Dragon claws', points: 2 }, { label: 'Twisted bow', points: 3 }] }],
    ['Lizardman shaman kill', 'slayer_helmet', 2, 1],
    ['100 Tithe Farm points', 'farming_skill', 1, 1],
    ['Sarachnis kill', 'sarachnis', 3, 1]],
  varlamore: [
    ['Fortis Colosseum wave 3', 'sol_heredit', 3, 1],
    ['Hunter Guild rumour', 'hunter_skill', 1, 1],
    ['Two uniques from each Moon', 'blood_moon', 4,
      { completion: 'points_per_set', per_set: 2,
        options: [{ label: 'Blood moon piece', grp: 'Blood Moon' }, { label: 'Blue moon piece', grp: 'Blue Moon' }] }],
    ['Pickpocket a wealthy citizen', 'thieving_skill', 1, 1]],
};

/** Enough on top of those to fill a board of a hundred. */
const MORE = [
  ['Zamorak hilt', 'zamorak_hilt'], ['Cerberus crystal', 'cerberus'], ['Any Nex unique', 'nex'],
  ['Corp kill', 'corporeal_beast'], ['Hespori seed', 'hespori'], ['3 Tempoross permits', 'tempoross', 3],
  ['Dragon warhammer', 'dragon_warhammer'], ['Infernal cape', 'infernal_cape'], ['Twisted bow', 'twisted_bow'],
  ['Araxxor fang', 'araxxor'], ['Phantom Muspah kill', 'phantom_muspah', 2], ['Scurrius spine', 'scurrius'],
  ['Tormented synapse', 'tormented_demon'], ['Skotizo kill', 'skotizo'], ['Vardorvis kill', 'vardorvis', 2],
  ['Duke Sucellus kill', 'duke_sucellus'], ['The Whisperer kill', 'the_whisperer'], ['The Leviathan kill', 'the_leviathan'],
  ['Abyssal Sire unsired', 'unsired'], ['Alchemical Hydra kill', 'alchemical_hydra', 2], ['Zalcano shard', 'zalcano'],
  ['King Black Dragon heads', 'king_black_dragon'], ['Phosani’s Nightmare kill', 'phosanis_nightmare'],
  ['General Graardor kill', 'general_graardor', 2], ['Kree’arra kill', 'kreearra'], ['Commander Zilyana kill', 'commander_zilyana'],
  ['K’ril Tsutsaroth kill', 'kril_tsutsaroth'], ['Venenatis kill', 'venenatis'], ['Vet’ion kill', 'vetion'],
  ['Scorpia kill', 'scorpia'], ['Chaos Elemental kill', 'chaos_elemental'], ['Easy clue scroll', 'clue_scroll_easy', 2],
  ['Medium clue scroll', 'clue_scroll_medium'], ['Hard clue scroll', 'clue_scroll_hard'], ['Elite clue scroll', 'clue_scroll_elite'],
  ['Master clue scroll', 'clue_scroll_master'], ['Smith a rune platebody', 'smithing_skill'], ['Mine a runite ore', 'mining_skill'],
  ['Cut 50 yew logs', 'woodcutting_skill', 2], ['Build an oak larder', 'construction_skill'], ['Cut an onyx', 'onyx'],
  ['String 100 bows', 'fletching_skill'], ['Sail to a new island', 'sailing_skill'], ['Akkha kill', 'akkha'],
  ['Zebak kill', 'zebak'], ['Kephri kill', 'kephri'], ['Tumeken’s shadow', 'tumekens_shadow'],
  ['Vasa Nistirio kill', 'vasa_nistirio'], ['Tekton kill', 'tekton'], ['Dragon pickaxe', 'dragon_pickaxe'],
  ['Primordial boots', 'primordial_boots'], ['Zenyte shard', 'zenyte_shard'], ['Win a soul cape', 'soul_cape'],
];

/** What a task asks for, as the columns a tile has for it. */
export const ruleOf = (ask = 1) => (typeof ask === 'number' ? { required_evidence: ask } : ask);

const ALL = [
  ...Object.values(REGION_TASKS).flat().map(([name, icon, , ask]) => ({ name, icon, ...ruleOf(ask) })),
  ...MORE.map(([name, icon, ask]) => ({ name, icon, ...ruleOf(ask) })),
];

export function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const k = Math.floor(random() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

/** `count` different tasks in no order, with one of every rule a tile can have among them. */
export function dealTasks(count, random) {
  const special = ALL.filter((t) => t.options || t.completion);
  const plain = ALL.filter((t) => !special.includes(t));
  return shuffled([...special, ...shuffled(plain, random).slice(0, count - special.length)], random);
}
