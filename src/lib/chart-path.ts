export function svgLinePath(
  values: readonly (number | null)[],
  xAt: (index: number) => number,
  yAt: (value: number) => number,
): string {
  let drawing = false;
  const commands: string[] = [];
  values.forEach((value, index) => {
    if (value == null || !Number.isFinite(value)) {
      drawing = false;
      return;
    }
    const x = xAt(index);
    const y = yAt(value);
    commands.push(`${drawing ? "L" : "M"}${trim(x)} ${trim(y)}`);
    drawing = true;
  });
  return commands.join(" ");
}

function trim(value: number): string {
  return Number(value.toFixed(2)).toString();
}
