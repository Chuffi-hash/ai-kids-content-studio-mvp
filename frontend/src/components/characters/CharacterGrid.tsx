import { Character } from '../../services/character.service';
import CharacterCard from './CharacterCard';

interface CharacterGridProps {
  characters: Character[];
  onEdit: (character: Character) => void;
  onCustomize?: (character: Character) => void;
  onOpenStudio?: (character: Character) => void;
  onDuplicate?: (character: Character) => void;
  onDelete: (id: string, name: string) => void;
  selectedCharacterIds?: string[];
  onToggleSelect?: (characterId: string) => void;
}

export default function CharacterGrid({
  characters,
  onEdit,
  onCustomize,
  onOpenStudio,
  onDuplicate,
  onDelete,
  selectedCharacterIds = [],
  onToggleSelect,
}: CharacterGridProps) {
  return (
    <div className="character-grid">
      {characters.map((character) => (
        <CharacterCard
          key={character.id}
          character={character}
          onEdit={() => onEdit(character)}
          onCustomize={onCustomize ? () => onCustomize(character) : undefined}
          onOpenStudio={onOpenStudio ? () => onOpenStudio(character) : undefined}
          onDuplicate={onDuplicate ? () => onDuplicate(character) : undefined}
          onDelete={() => onDelete(character.id, character.name)}
          isSelected={selectedCharacterIds.includes(character.id)}
          onToggleSelect={onToggleSelect ? () => onToggleSelect(character.id) : undefined}
        />
      ))}
    </div>
  );
}
