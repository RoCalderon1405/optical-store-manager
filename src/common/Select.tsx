import { Select as Base } from "@base-ui/react/select";

type Option = { value: string; label: string };

export function Select({ label, name, value, options, onValueChange, describedBy }: { label: string; describedBy?: string; name?: string; value: string; options: readonly Option[]; onValueChange: (value: string) => void }) {
  return (
    <Base.Root name={name} items={options} value={value} onValueChange={(v) => { if (v !== null) onValueChange(v); }}>
      <Base.Trigger className="ui-select" aria-label={label} aria-describedby={describedBy}>
        <Base.Value />
        <Base.Icon aria-hidden="true">▾</Base.Icon>
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner className="ui-select-positioner" alignItemWithTrigger={false} sideOffset={4}>
          <Base.Popup className="ui-select-popup">
            <Base.List>
              {options.map((o) => (
                <Base.Item key={o.value} value={o.value} className="ui-option">
                  <Base.ItemText>{o.label}</Base.ItemText>
                  <Base.ItemIndicator aria-hidden="true">✓</Base.ItemIndicator>
                </Base.Item>
              ))}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
