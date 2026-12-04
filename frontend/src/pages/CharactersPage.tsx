import { useState, useEffect } from "react";
import {
  Character,
  getAllCharacters,
  createCharacter,
  updateCharacter,
  deleteCharacter,
  deleteCharacters,
  duplicateCharacter,
} from "../services/character.service";
import CharacterLibraryHeader from "../components/characters/CharacterLibraryHeader";
import CharacterToolbar from "../components/characters/CharacterToolbar";
import CharacterGrid from "../components/characters/CharacterGrid";
import CharacterEmptyState from "../components/characters/CharacterEmptyState";
import CharacterBuilderModal from "../components/characters/CharacterBuilderModal";
import CharacterStudioModal from "../components/characters/CharacterStudioModal";
import { ConfirmModal } from "../components/common/ConfirmModal";
import { CloseIcon } from "../components/common/Icons";
import "../components/characters/characters.css";

export default function CharactersPage() {
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBuilderModal, setShowBuilderModal] = useState(false);
  const [builderCharacter, setBuilderCharacter] = useState<Character | null>(
    null,
  );
  const [showStudioModal, setShowStudioModal] = useState(false);
  const [studioCharacter, setStudioCharacter] = useState<Character | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [speciesFilter, setSpeciesFilter] = useState("");
  const [personalityFilter, setPersonalityFilter] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; name: string } | null>(null);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    loadCharacters();
  }, []);

  async function loadCharacters() {
    try {
      setLoading(true);
      const data = await getAllCharacters();
      setCharacters(data);
    } catch (error) {
      console.error("Failed to load characters:", error);
    } finally {
      setLoading(false);
    }
  }

  function handleDeleteCharacter(id: string, name: string) {
    setDeleteConfirm({ id, name });
  }

  async function confirmDeleteCharacter() {
    if (!deleteConfirm || isDeleting) return;

    try {
      setIsDeleting(true);
      setApiError(null);
      await deleteCharacter(deleteConfirm.id);
      setCharacters((current) => current.filter((character) => character.id !== deleteConfirm.id));
      setSelectedCharacterIds((current) => current.filter((id) => id !== deleteConfirm.id));
      setDeleteConfirm(null);
    } catch (error: any) {
      console.error("Failed to delete character:", error);
      setApiError(error?.message || "Failed to delete character. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  }

  function toggleCharacterSelection(characterId: string) {
    setSelectedCharacterIds((current) =>
      current.includes(characterId)
        ? current.filter((id) => id !== characterId)
        : [...current, characterId]
    );
  }

  function toggleAllFilteredCharacters() {
    const visibleIds = filteredCharacters.map((character) => character.id);
    setSelectedCharacterIds((current) => {
      if (visibleIds.every((id) => current.includes(id))) {
        return current.filter((id) => !visibleIds.includes(id));
      }
      return Array.from(new Set([...current, ...visibleIds]));
    });
  }

  async function confirmBulkDeleteCharacters() {
    if (selectedCharacterIds.length === 0 || isBulkDeleting) return;

    const idsToDelete = [...selectedCharacterIds];
    try {
      setIsBulkDeleting(true);
      setApiError(null);
      const result = await deleteCharacters(idsToDelete);
      const deletedIds = new Set(result.ids || idsToDelete);
      setCharacters((current) => current.filter((character) => !deletedIds.has(character.id)));
      setSelectedCharacterIds((current) => current.filter((id) => !deletedIds.has(id)));
      setShowBulkDeleteConfirm(false);
    } catch (error: any) {
      console.error("Failed to bulk delete characters:", error);
      setApiError(error?.message || "Failed to delete selected characters. Please try again.");
    } finally {
      setIsBulkDeleting(false);
    }
  }

  function handleEditCharacter(character: Character) {
    handleOpenBuilder(character);
  }

  function handleOpenBuilder(character?: Character | null) {
    setBuilderCharacter(character || null);
    setShowBuilderModal(true);
  }

  function handleOpenStudio(character?: Character | null) {
    setStudioCharacter(character || null);
    setShowStudioModal(true);
  }

  async function handleSaveFromBuilder(data: any) {
    try {
      setApiError(null);
      if (builderCharacter) {
        await updateCharacter(builderCharacter.id, data);
      } else {
        await createCharacter(data);
      }
      loadCharacters();
    } catch (error: any) {
      console.error("Failed to save character from builder:", error);
      setApiError(error.message || "Failed to save character. A character with this name may already exist.");
    }
  }

  async function handleDuplicateCharacter(id: string) {
    try {
      setApiError(null);
      await duplicateCharacter(id);
      loadCharacters();
    } catch (error) {
      console.error("Failed to duplicate character:", error);
      setApiError("Failed to duplicate character. Please try again.");
    }
  }

  function handleClearFilters() {
    setSpeciesFilter("");
    setPersonalityFilter("");
    setSearchQuery("");
  }

  const hasActiveFilters = Boolean(
    searchQuery || speciesFilter || personalityFilter,
  );

  // Dynamically extract all unique species from characters plus standard list
  const standardSpeciesList = [
    'Human',
    'Bear',
    'Animal',
    'Fantasy Creature',
    'Robot',
    'Alien',
    'Plant',
    'Object',
  ];
  const dynamicSpeciesOptions = Array.from(
    new Set([
      ...standardSpeciesList,
      ...characters
        .map((c) => c.species?.trim())
        .filter(Boolean)
        .map((s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()),
      'Other',
    ])
  );

  // Dynamically extract all individual traits from characters' personalities
  const standardTraitsList = [
    'Brave',
    'Cheerful',
    'Helpful',
    'Loyal',
    'Curious',
    'Kind',
    'Wise',
    'Playful',
    'Shy',
    'Adventurous',
    'Smart',
    'Funny',
    'Strong',
    'Gentle',
    'Creative',
    'Energetic',
  ];
  const dynamicPersonalityOptions = Array.from(
    new Set([
      ...standardTraitsList,
      ...characters
        .flatMap((c) =>
          (c.personality || '')
            .split(/[,;&/]+/)
            .map((t) => t.trim())
            .filter((t) => t.length > 1)
        )
        .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()),
      'Other',
    ])
  );

  const filteredCharacters = characters.filter((character) => {
    const matchesSearch =
      character.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      character.species.toLowerCase().includes(searchQuery.toLowerCase()) ||
      character.personality.toLowerCase().includes(searchQuery.toLowerCase());

    const cSpecies = (character.species || '').toLowerCase();
    const fSpecies = (speciesFilter || '').toLowerCase();

    let matchesSpecies = true;
    if (speciesFilter) {
      if (fSpecies === 'other') {
        matchesSpecies = !standardSpeciesList.some(
          (s) => s.toLowerCase() === cSpecies
        );
      } else if (fSpecies === 'animal') {
        matchesSpecies =
          cSpecies.includes('animal') ||
          cSpecies.includes('bear') ||
          cSpecies.includes('dog') ||
          cSpecies.includes('cat') ||
          cSpecies.includes('rabbit');
      } else {
        matchesSpecies = cSpecies.includes(fSpecies);
      }
    }

    const cPersonality = (character.personality || '').toLowerCase();
    const fPersonality = (personalityFilter || '').toLowerCase();

    let matchesPersonality = true;
    if (personalityFilter) {
      if (fPersonality === 'other') {
        matchesPersonality = !standardTraitsList.some((trait) =>
          cPersonality.includes(trait.toLowerCase())
        );
      } else {
        matchesPersonality = cPersonality.includes(fPersonality);
      }
    }

    return matchesSearch && matchesSpecies && matchesPersonality;
  });

  const allFilteredSelected =
    filteredCharacters.length > 0 &&
    filteredCharacters.every((character) => selectedCharacterIds.includes(character.id));

  return (
    <div className="character-library">
      <CharacterLibraryHeader
        onCreateCharacter={() => handleOpenBuilder(null)}
        onOpenBuilder={() => handleOpenBuilder(null)}
        onOpenStudio={() => handleOpenStudio(null)}
      />
      <CharacterToolbar
        searchQuery={searchQuery}
        speciesFilter={speciesFilter}
        personalityFilter={personalityFilter}
        speciesOptions={dynamicSpeciesOptions}
        personalityOptions={dynamicPersonalityOptions}
        onSearchChange={setSearchQuery}
        onSpeciesChange={setSpeciesFilter}
        onPersonalityChange={setPersonalityFilter}
        onClearFilters={handleClearFilters}
        hasActiveFilters={hasActiveFilters}
      />

      {!loading && filteredCharacters.length > 0 && (
        <div className="character-selection-toolbar">
          <label className="character-select-all">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleAllFilteredCharacters}
              aria-label="Select all visible characters"
            />
            <span>Select all visible</span>
          </label>
          {selectedCharacterIds.length > 0 && (
            <>
              <span className="character-selection-count">{selectedCharacterIds.length} selected</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSelectedCharacterIds([])}
              >
                Clear selection
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setShowBulkDeleteConfirm(true)}
              >
                Delete selected ({selectedCharacterIds.length})
              </button>
            </>
          )}
        </div>
      )}

      {apiError && (
        <div className="api-error">
          <span>{apiError}</span>
          <button onClick={() => setApiError(null)} className="error-close" aria-label="Dismiss error">
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="character-loading">Loading characters...</div>
      ) : filteredCharacters.length === 0 ? (
        <CharacterEmptyState onCreateCharacter={() => handleOpenBuilder(null)} />
      ) : (
        <CharacterGrid
          characters={filteredCharacters}
          onEdit={handleEditCharacter}
          onCustomize={(char) => handleOpenBuilder(char)}
          onOpenStudio={(char) => handleOpenStudio(char)}
          onDuplicate={(char) => handleDuplicateCharacter(char.id)}
          onDelete={handleDeleteCharacter}
          selectedCharacterIds={selectedCharacterIds}
          onToggleSelect={toggleCharacterSelection}
        />
      )}

      <CharacterStudioModal
        isOpen={showStudioModal}
        character={studioCharacter}
        onClose={() => {
          setShowStudioModal(false);
          setStudioCharacter(null);
        }}
        onSaved={loadCharacters}
      />

      <CharacterBuilderModal
        isOpen={showBuilderModal}
        character={builderCharacter}
        onClose={() => {
          setShowBuilderModal(false);
          setBuilderCharacter(null);
        }}
        onSave={handleSaveFromBuilder}
        onDuplicate={handleDuplicateCharacter}
      />

      <ConfirmModal
        isOpen={deleteConfirm !== null}
        title="Delete Character"
        message={`Are you sure you want to delete "${deleteConfirm?.name}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        onConfirm={confirmDeleteCharacter}
        onCancel={() => !isDeleting && setDeleteConfirm(null)}
        isLoading={isDeleting}
      />

      <ConfirmModal
        isOpen={showBulkDeleteConfirm}
        title={`Delete ${selectedCharacterIds.length} characters?`}
        message={`This permanently deletes ${selectedCharacterIds.length} selected character records and removes them from every story that uses them. Their generated character records cannot be restored.`}
        confirmText={isBulkDeleting ? "Deleting..." : `Delete ${selectedCharacterIds.length} characters`}
        cancelText="Keep characters"
        onConfirm={confirmBulkDeleteCharacters}
        onCancel={() => !isBulkDeleting && setShowBulkDeleteConfirm(false)}
        isLoading={isBulkDeleting}
      />
    </div>
  );
}
