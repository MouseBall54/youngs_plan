import { ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { DateInput } from "@astryxdesign/core/DateInput";
import type { InputStatus } from "@astryxdesign/core/Field";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

export function errorStatus(message?: string): InputStatus | undefined {
  return message ? { type: "error", message } : undefined;
}

export function labelOptions(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

/** Forms keep dates as strings, with "" for an empty one. */
export function DateField({
  label,
  isLabelHidden,
  error,
  min,
  value,
  onChange
}: {
  label: string;
  isLabelHidden?: boolean;
  error?: string;
  min?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <DateInput
      label={label}
      isLabelHidden={isLabelHidden}
      status={errorStatus(error)}
      min={min as ISODateString | undefined}
      value={(value || undefined) as ISODateString | undefined}
      onChange={(next) => onChange(next ?? "")}
      width="100%"
    />
  );
}

export function Notice({ message, tone, onDismiss }: { message: string; tone?: "success"; onDismiss: () => void }) {
  return (
    <Banner
      className="notice"
      status={tone ?? "error"}
      role={tone === "success" ? "status" : "alert"}
      title={message}
      isDismissable
      dismissLabel="알림 닫기"
      onDismiss={onDismiss}
    />
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <Banner className="formError" status="error" role="alert" tabIndex={-1} title={message} />;
}

export function PanelTitle({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <div className="insightPanelTitle">
      <span>{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
    </div>
  );
}

export function Segmented({
  label,
  layout = "fill",
  options,
  value,
  onChange
}: {
  label: string;
  layout?: "fill" | "hug";
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SegmentedControl label={label} layout={layout} value={value} onChange={onChange}>
      {Object.entries(options).map(([key, optionLabel]) => (
        <SegmentedControlItem key={key} value={key} label={optionLabel} />
      ))}
    </SegmentedControl>
  );
}

export function TabButton({ active, icon, label, onClick }: { active: boolean; icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button className={active ? "active" : ""} type="button" aria-current={active ? "page" : undefined} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
}
