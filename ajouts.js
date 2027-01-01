// Réglages de la radio que l'appli Android n'a pas encore : essayés ici d'abord. À reprendre dans RadioMenu.kt, puis à retirer d'ici.
const Rev = { now: 46 };                                     // firmware de la radio reliée
{
  const q = [-48, -44, -40, -38, -36, -32, -28, -24, -20, -16, -14, -12, -8, -4, 0, 4, 8, 12, 14, 16, 18, 20, 22, 23, 24, 26, 28, 32, 35, 36, 38, 40, 42, 44, 48, 51, 52, 56];      // quarts d'heure, settings.c
  const zone = x => 'UTC' + (x < 0 ? '−' : '+') + Math.floor(Math.abs(x) / 4) + (x % 4 ? ' h ' + Math.abs(x) % 4 * 15 : ' h'), sys = CAT.sections.find(s => s.id === 'sys').set, at = sys.findIndex(s => s.radio === 'GPS');
  CAT.kinds.push({ c: q.map((x, i) => [i, zone(x)]) }, { s: 1 });
  sys.splice(at + 1, 0, { p: 132, name: 'Fuseau horaire du GPS', radio: 'GpsTZ', help: 'France : UTC+1 h. L’heure d’été est le réglage suivant.', num: [78, null], k: [CAT.kinds.length - 2, null] });
  sys.push({ p: 137, name: 'Bluetooth de la radio', radio: 'BlueTh', help: 'Réglages simples sans boîtier. Ni code ni association : à couper quand il ne sert pas.', rev: 44, num: [93, null], k: [CAT.kinds.length - 1, null] });
}
