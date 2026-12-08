import React from 'react';

const VOICE_GROUPS: Array<{ label: string; voices: Array<{ id: string; label: string }> }> = [
  {
    label: 'Kokoro Hindi',
    voices: [
      { id: 'hm_omega', label: 'Hindi Male (hm_omega)' },
      { id: 'hm_psi', label: 'Hindi Male Deep (hm_psi)' },
      { id: 'hf_alpha', label: 'Hindi Female (hf_alpha)' },
      { id: 'hf_beta', label: 'Hindi Female Warm (hf_beta)' },
    ],
  },
  {
    label: 'Kokoro English',
    voices: [
      { id: 'am_adam', label: 'English Male (am_adam)' },
      { id: 'bm_daniel', label: 'English Male UK (bm_daniel)' },
      { id: 'bm_george', label: 'English Male Deep (bm_george)' },
      { id: 'af_heart', label: 'English Female (af_heart)' },
      { id: 'af_bella', label: 'English Female Soft (af_bella)' },
    ],
  },
  {
    label: 'Fish Audio',
    voices: [
      { id: 'fish_male_narrator', label: 'Fish Hindi Male (Kabir)' },
      { id: 'fish_male_storyteller', label: 'Fish Hindi Male Storyteller (Rajnish)' },
      { id: 'fish_female_narrator', label: 'Fish Hindi Female (Pooja)' },
      { id: 'fish_male_friendly', label: 'Fish English Male (Leo)' },
      { id: 'fish_female_bright', label: 'Fish English Female (Aria)' },
      { id: 'fish_default', label: 'Fish Default' },
    ],
  },
  {
    label: 'Edge TTS — Microsoft Neural',
    voices: [
      { id: 'edge_hi_swara',  label: 'Hindi Female — Swara ★ (best Hindi)' },
      { id: 'edge_hi_madhur', label: 'Hindi Male — Madhur ★ (best Hindi)' },
      { id: 'edge_en_aria',   label: 'English Female — Aria (US)' },
      { id: 'edge_en_jenny',  label: 'English Female — Jenny (US)' },
      { id: 'edge_en_guy',    label: 'English Male — Guy (US)' },
      { id: 'edge_en_ryan',   label: 'English Male — Ryan (UK)' },
      { id: 'edge_en_sonia',  label: 'English Female — Sonia (UK)' },
    ],
  },
];

const KNOWN_VOICE_IDS = new Set(VOICE_GROUPS.flatMap((g) => g.voices.map((v) => v.id)));

/** Options for a dialogue voice <select>; keeps an unlisted current voice selectable instead of silently showing the first option. */
export const DialogueVoiceOptions: React.FC<{ current?: string }> = ({ current }) => (
  <>
    {current && !KNOWN_VOICE_IDS.has(current) && <option value={current}>{current}</option>}
    {VOICE_GROUPS.map((group) => (
      <optgroup key={group.label} label={group.label}>
        {group.voices.map((v) => (
          <option key={v.id} value={v.id}>{v.label}</option>
        ))}
      </optgroup>
    ))}
  </>
);
