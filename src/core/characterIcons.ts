const raceIcons: Readonly<Partial<Record<number, string>>> = {
  1: "human",
  2: "orc",
  3: "dwarf",
  4: "night-elf",
  5: "undead",
  6: "tauren",
  7: "gnome",
  8: "troll",
  95: "skyborne",
  96: "skyborne",
};

const classIcons: Readonly<Partial<Record<number, string>>> = {
  1: "warrior",
  2: "paladin",
  3: "hunter",
  4: "rogue",
  5: "priest",
  7: "shaman",
  8: "mage",
  9: "warlock",
  11: "druid",
};

export function characterIcon(kind: "race" | "class", id: number): string | undefined {
  const name = (kind === "race" ? raceIcons : classIcons)[id];
  return name ? `${import.meta.env.BASE_URL}character-icons/${name}.webp` : undefined;
}
