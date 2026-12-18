const FILLER = new Set(['the', 'and', 'with', 'who', 'has', 'her', 'his', 'character', 'story', 'की', 'का', 'के', 'है', 'और', 'एक', 'में', 'पर', 'से']);

/** There is only one Earth, however a script words it. */
const EARTH_NAME = /^(?:(?:planet|mother) )?earth$|^terra$|^(?:धरती|पृथ्वी)(?: माँ| माता)?$/i;

function descriptionWords(name: string, description?: string | null): Set<string> {
  const words = (value: string) => value.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  const nameWords = new Set(words(name));
  return new Set(words(description || '').filter((w) => w.length > 1 && !FILLER.has(w) && !nameWords.has(w)));
}

/** Placeholder text such as "Character Mira" says nothing about who the character is. */
export function hasRealDescription(name: string, description?: string | null): boolean {
  return descriptionWords(name, description).size > 0;
}

export function describesSameCharacter(name: string, a?: string | null, b?: string | null): boolean {
  const left = descriptionWords(name, a);
  const right = descriptionWords(name, b);
  if (left.size === 0 || right.size === 0) return false;
  const shared = [...left].filter((w) => right.has(w)).length;
  return shared / (left.size + right.size - shared) >= 0.5;
}

/**
 * Names are not unique across stories. A story keeps its own character; another story's
 * character is reused only when the script describes the same person, or describes nobody.
 */
export function pickReusableCharacter<T extends { id: string; visualDescription?: string | null }>(
  name: string,
  description: string | null | undefined,
  sameNameCharacters: T[],
  ownCharacterIds: Iterable<string> = [],
): T | undefined {
  const own = new Set(ownCharacterIds);
  const alreadyInStory = sameNameCharacters.find((c) => own.has(c.id));
  if (alreadyInStory) return alreadyInStory;
  if (EARTH_NAME.test(name.trim()) || !hasRealDescription(name, description)) return sameNameCharacters[0];
  return sameNameCharacters.find((c) => describesSameCharacter(name, description, c.visualDescription));
}
