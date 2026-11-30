/** "Breakfast food" -> "Name a breakfast food". */
export function ask(prompt) {
  if (/^something\b/i.test(prompt)) return `Name ${prompt[0].toLowerCase()}${prompt.slice(1)}`;
  const first = prompt.split(' ')[0];
  // all-caps words and names keep their capital: "a US state", "a Disney villain"
  const acronym = (first.length > 1 && first === first.toUpperCase()) || /^(Indian|Thanksgiving|Harry|Marvel|Taylor|Disney|Mario|Christmas|Greek|Olympic)$/.test(first);
  const an = /^(NBA|NFL|MLB)\b/.test(prompt) || (!/^US\b/.test(prompt) && /^[aeiou]/i.test(prompt));
  return `Name ${an ? 'an' : 'a'} ${acronym ? prompt : prompt[0].toLowerCase() + prompt.slice(1)}`;
}
