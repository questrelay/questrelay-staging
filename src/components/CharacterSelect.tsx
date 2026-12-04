import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { characterIcon } from "../core/characterIcons";

export function CharacterSelect({ kind, value, options, onChange }: {
  kind: "race" | "class";
  value: number;
  options: { id: number; name: string }[];
  onChange: (id: number) => void;
}) {
  return (
    <Select.Root value={options.some(option => option.id === value) ? String(value) : ""} disabled={options.length === 0}
      onValueChange={(id) => onChange(Number(id))}>
      <Select.Trigger id={`character-${kind}`} className="select character-select">
        <Select.Value placeholder={kind === "race" ? "Choose a race" : "Choose a class"} />
        <Select.Icon asChild><ChevronDown size={15} aria-hidden="true" /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="character-select-menu" position="popper" sideOffset={4} collisionPadding={8}
          aria-label={kind === "race" ? "Race" : "Class"}>
          <Select.ScrollUpButton className="character-select-scroll"><ChevronUp size={16} /></Select.ScrollUpButton>
          <Select.Viewport>
            {options.map(({ id, name }) => {
              const icon = characterIcon(kind, id);
              return (
                <Select.Item key={id} value={String(id)} textValue={name} className="character-select-option">
                  <Select.ItemText>
                    <span className="character-select-choice">
                      {icon && <img src={icon} alt="" width={24} height={24} />}
                      {name}
                    </span>
                  </Select.ItemText>
                  <Select.ItemIndicator asChild><Check size={16} aria-hidden="true" /></Select.ItemIndicator>
                </Select.Item>
              );
            })}
          </Select.Viewport>
          <Select.ScrollDownButton className="character-select-scroll"><ChevronDown size={16} /></Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
