import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { assetLabels, assetScopes, scopeKey } from "./format";
import type { AssetType } from "./types";
import { Segmented } from "./ui";

/** Picks the asset types to look at. No type picked means all of them. */
export function ScopeControl({ held, value, onChange }: { held: AssetType[]; value: AssetType[]; onChange: (types: AssetType[]) => void }) {
  const key = scopeKey(value, held);
  const options = Object.fromEntries(
    Object.entries(assetScopes)
      .filter(([, scope]) => scope.types.length === 0 || scope.types.some((type) => held.includes(type)))
      .map(([scopeName, scope]) => [scopeName, scope.label])
  );

  function toggle(type: AssetType) {
    const next = value.includes(type) ? value.filter((item) => item !== type) : [...value, type];
    onChange(held.every((item) => next.includes(item)) ? [] : next);
  }

  return (
    <div className="scopeControl">
      <Segmented
        label="자산 범위"
        options={key ? options : { ...options, custom: "직접" }}
        value={key ?? "custom"}
        onChange={(next) => next in assetScopes && onChange(assetScopes[next as keyof typeof assetScopes].types)}
      />
      <div role="group" aria-label="분류 골라 보기">
        {held.map((type) => (
          <ToggleButton key={type} label={assetLabels[type]} isPressed={value.includes(type)} onPressedChange={() => toggle(type)} />
        ))}
      </div>
    </div>
  );
}
