import React from 'react';

export interface StorySettingsProps {
  ageGroup?: string;
  durationSeconds?: number;
  language?: string;
  audience?: string;
  genre: string;
  visualStyle: string;
  onAgeGroupChange?: (value: string) => void;
  onDurationChange?: (value: number) => void;
  onLanguageChange?: (value: string) => void;
  onAudienceChange?: (value: string) => void;
  onGenreChange: (value: string) => void;
  onVisualStyleChange: (value: string) => void;
}

export default function StorySettings({
  ageGroup = 'All ages',
  durationSeconds = 60,
  language = 'Hindi',
  audience,
  genre,
  visualStyle,
  onAgeGroupChange,
  onDurationChange,
  onLanguageChange,
  onAudienceChange,
  onGenreChange,
  onVisualStyleChange,
}: StorySettingsProps) {
  const currentAge = ageGroup || audience || 'All ages';

  const handleAgeChange = (val: string) => {
    if (onAgeGroupChange) onAgeGroupChange(val);
    if (onAudienceChange) onAudienceChange(val);
  };

  return (
    <div className="story-settings">
      <label>
        Target Age Group *
        <select
          value={currentAge}
          onChange={(e) => handleAgeChange(e.target.value)}
        >
          <option value="All ages">All Ages (General)</option>
          <option value="Adults">Adults</option>
          <option value="Teens">Teens (13–17)</option>
          <option value="Kids 8-12">Kids (8–12 years)</option>
          <option value="4-7 years">Young Kids (4–7 years)</option>
          <option value="2-4 years">Toddlers (2–4 years)</option>
        </select>
      </label>

      {onDurationChange && (
        <label>
          Story Duration *
          <select
            value={durationSeconds}
            onChange={(e) => onDurationChange(Number(e.target.value))}
          >
            <option value={0}>♾️ No Limit / Script Length (Auto)</option>
            <option value={30}>30s (Quick Teaser ~3 scenes)</option>
            <option value={60}>60s (Standard 1 Min ~4 scenes)</option>
            <option value={120}>120s (Extended 2 Mins ~5 scenes)</option>
            <option value={180}>180s (Full Story 3 Mins ~6 scenes)</option>
          </select>
        </label>
      )}

      {onLanguageChange && (
        <label>
          Language *
          <select
            value={language}
            onChange={(e) => onLanguageChange(e.target.value)}
          >
            <option value="Hindi">Hindi (हिन्दी) [Default]</option>
            <option value="English">English</option>
            <option value="Spanish">Spanish</option>
            <option value="French">French</option>
            <option value="German">German</option>
            <option value="Japanese">Japanese</option>
          </select>
        </label>
      )}

      <label>
        Genre
        <select value={genre} onChange={(e) => onGenreChange(e.target.value)}>
          <option value="Adventure">Adventure & Quest</option>
          <option value="Bedtime">Bedtime & Calm</option>
          <option value="Educational">Educational & Science</option>
          <option value="Comedy">Fun & Playful / Comedy</option>
          <option value="Fantasy">Magic & Fantasy</option>
          <option value="Friendship">Friendship & Social</option>
          <option value="Moral">Moral & Fable</option>
          <option value="Sci-Fi">Sci-Fi & Space</option>
          <option value="Nature">Nature & Animals</option>
          <option value="Superhero">Action & Superhero</option>
          <option value="Mystery">Mystery & Detective</option>
          <option value="Rhymes">Nursery Rhyme & Music</option>
          <option value="DailyLife">Everyday Life & Family</option>
          <option value="Documentary">Documentary & Historical</option>
          <option value="Nostalgia">Nostalgia & Then vs Now</option>
          <option value="Biography">Biography & True Story</option>
          {![
            "Adventure", "Bedtime", "Educational", "Comedy", "Fantasy",
            "Friendship", "Moral", "Sci-Fi", "Nature", "Superhero",
            "Mystery", "Rhymes", "DailyLife"
          ].includes(genre) && (
            <option value={genre}>{genre}</option>
          )}
        </select>
      </label>

      <label>
        Visual Style
        <select
          value={visualStyle}
          onChange={(e) => onVisualStyleChange(e.target.value)}
        >
          <option value="Storybook">Storybook Illustration</option>
          <option value="Cinematic Documentary">Cinematic Documentary</option>
          <option value="Nostalgic Vintage">Nostalgic Vintage</option>
          <option value="Cartoon">2D Cartoon Style</option>
          <option value="Anime">Anime & Chibi</option>
          <option value="Watercolor">Watercolor</option>
          <option value="3D">3D Rendered Style</option>
        </select>
      </label>
    </div>
  );
}
