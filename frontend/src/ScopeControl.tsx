import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { assetLabels, assetScopes, scopeKey } from "./format";
import type { AssetType } from "./types";

/** Picks the asset types to look at, in one row: ready-made groups first, then single types. No type picked means all of them. */
export function ScopeControl({ held, value, onChange }: { held: AssetType[]; value: AssetType[]; onChange: (types: AssetType[]) => void }) {
  const key = scopeKey(value, held);
  // A group of a single held type would only repeat that type.
  const groups = Object.entries(assetScopes).filter(([name, scope]) => name === "all" || scope.types.filter((type) => held.includes(type)).length > 1);

  function toggle(type: AssetType) {
    const next = value.includes(type) ? value.filter((item) => item !== type) : [...value, type];
    onChange(held.every((item) => next.includes(item)) ? [] : next);
  }

  return (
    <div className="scopeControl" role="group" aria-label="자산 범위">
      {groups.map(([name, scope]) => (
        <ToggleButton key={name} label={scope.label} isPressed={name === key} onPressedChange={() => onChange(scope.types)} />
      ))}
      <i aria-hidden="true" />
      {held.map((type) => (
        <ToggleButton key={type} label={assetLabels[type]} isPressed={value.includes(type)} onPressedChange={() => toggle(type)} />
      ))}
    </div>
  );
}
