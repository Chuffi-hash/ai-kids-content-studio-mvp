import React from "react";
import type { CharacterInstance, VectorSceneData } from "../../types/animation";

type CameraZoom = NonNullable<VectorSceneData["cameraZoom"]>;

interface CameraZoomControlsProps {
  zoom?: CameraZoom;
  characterInstances: CharacterInstance[];
  viewport: { width: number; height: number };
  onChange: (zoom: CameraZoom | undefined) => void;
}

const PRESETS: Array<{ id: string; label: string; from: number; to: number }> = [
  { id: "none", label: "None", from: 1, to: 1 },
  { id: "in", label: "Zoom in", from: 1, to: 1.35 },
  { id: "out", label: "Zoom out", from: 1.35, to: 1 },
  { id: "close", label: "Close-up", from: 1.6, to: 1.75 },
];

const AREAS: Array<{ id: string; label: string; x: number; y: number }> = [
  { id: "center", label: "Centre", x: 0.5, y: 0.5 },
  { id: "top", label: "Top", x: 0.5, y: 0.3 },
  { id: "bottom", label: "Bottom", x: 0.5, y: 0.7 },
  { id: "left", label: "Left", x: 0.3, y: 0.5 },
  { id: "right", label: "Right", x: 0.7, y: 0.5 },
];

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Where a character's face roughly is, as a fraction of the frame (its x/y is where it stands). */
function faceFocus(instance: CharacterInstance, viewport: { width: number; height: number }) {
  const faceOffset = viewport.height * 0.22 * (instance.scale || 1);
  return {
    x: round(Math.min(1, Math.max(0, instance.x / viewport.width))),
    y: round(Math.min(1, Math.max(0, (instance.y - faceOffset) / viewport.height))),
  };
}

/**
 * Camera zoom for a scene: how big the picture is at the start and the end, and what it zooms
 * into (an area of the frame or a character). The editor canvas and the video use the same zoom.
 */
export const CameraZoomControls: React.FC<CameraZoomControlsProps> = ({ zoom, characterInstances, viewport, onChange }) => {
  const from = zoom?.from ?? 1;
  const to = zoom?.to ?? 1;
  const focusX = zoom?.focusX ?? 0.5;
  const focusY = zoom?.focusY ?? 0.5;

  const focusOptions = [
    ...AREAS.map((area) => ({ id: `area:${area.id}`, label: area.label, x: area.x, y: area.y })),
    ...characterInstances.map((instance) => {
      const point = faceFocus(instance, viewport);
      return { id: `char:${instance.instanceId}`, label: `On ${instance.name || "character"}`, x: point.x, y: point.y };
    }),
  ];
  const selectedFocus =
    focusOptions.find((option) => Math.abs(option.x - focusX) < 0.01 && Math.abs(option.y - focusY) < 0.01)?.id || "custom";

  const update = (patch: Partial<CameraZoom>) => {
    const next: CameraZoom = { from, to, focusX, focusY, ...patch };
    onChange(next.from === 1 && next.to === 1 ? undefined : next);
  };

  const activePreset = PRESETS.find((preset) => preset.from === from && preset.to === to)?.id;

  return (
    <div className="ed-field-group" style={{ margin: 0 }} data-testid="camera-zoom-controls">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <label className="ed-field-label" style={{ margin: 0 }}>Camera Zoom</label>
        <span style={{ fontSize: "9px", color: "#94a3b8" }}>
          {from === to ? `${Math.round(from * 100)}%` : `${Math.round(from * 100)}% → ${Math.round(to * 100)}%`}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px", marginTop: "6px" }}>
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="ed-tool-btn"
            data-testid={`camera-zoom-preset-${preset.id}`}
            aria-pressed={activePreset === preset.id}
            style={{
              fontSize: "10.5px",
              padding: "5px 4px",
              ...(activePreset === preset.id ? { background: "var(--ed-accent, #7c3aed)", color: "#fff" } : {}),
            }}
            onClick={() => update({ from: preset.from, to: preset.to })}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {(["from", "to"] as const).map((key) => (
        <label key={key} style={{ display: "grid", gridTemplateColumns: "44px 1fr 40px", alignItems: "center", gap: "6px", marginTop: "6px", fontSize: "11px", color: "var(--ed-text)" }}>
          <span>{key === "from" ? "Start" : "End"}</span>
          <input
            type="range"
            min={100}
            max={250}
            step={5}
            value={Math.round((key === "from" ? from : to) * 100)}
            onChange={(event) => update({ [key]: Number(event.target.value) / 100 })}
            aria-label={key === "from" ? "Zoom at scene start" : "Zoom at scene end"}
            data-testid={`camera-zoom-${key}`}
          />
          <span style={{ textAlign: "right" }}>{Math.round((key === "from" ? from : to) * 100)}%</span>
        </label>
      ))}

      <label style={{ display: "grid", gridTemplateColumns: "44px 1fr", alignItems: "center", gap: "6px", marginTop: "6px", fontSize: "11px", color: "var(--ed-text)" }}>
        <span>Focus</span>
        <select
          className="ed-select"
          value={selectedFocus}
          data-testid="camera-zoom-focus"
          onChange={(event) => {
            const option = focusOptions.find((candidate) => candidate.id === event.target.value);
            if (option) update({ focusX: option.x, focusY: option.y });
          }}
        >
          {selectedFocus === "custom" && <option value="custom">Custom point</option>}
          {focusOptions.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>
      </label>
      <p style={{ fontSize: "10px", color: "#94a3b8", margin: "4px 0 0" }}>
        Zooms smoothly over the scene. Pick a character to move in on them while they speak.
      </p>
    </div>
  );
};
