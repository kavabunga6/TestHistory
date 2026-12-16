export type ClipboardStep = { action: string; expected: string };

// Excel and Sheets quote cells containing tabs, quotes or line breaks.
export function formatSteps(steps: ClipboardStep[]) {
  const cell = (text: string) =>
    /["\t\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  return steps.map(({ action, expected }) => [cell(action), cell(expected)].join("\t")).join("\n");
}

export function parseSteps(text: string, remaining: number): ClipboardStep[] | string {
  // A trailing tab represents the last step with an empty expected result.
  const input = text.replace(/\r\n?/g, "\n") + "\n";
  const steps: ClipboardStep[] = [];
  let row: string[] = [];
  let total = 0;
  let rowNumber = 1;
  let index = 0;
  const cell = /(?:"((?:[^"]|"")*)"|([^\t\n]*))(\t|\n)/y;
  while (index < input.length) {
    cell.lastIndex = index;
    const match = cell.exec(input);
    if (!match || cell.lastIndex === index) return "Проверьте разделители в списке.";
    index = cell.lastIndex;
    row.push(match[1]?.replaceAll('""', '"') ?? match[2] ?? "");
    if (match[3] === "\t") {
      if (row.length === 2)
        return `В строке ${rowNumber} больше двух столбцов. Выберите действие и ожидаемый результат.`;
      continue;
    }
    const [action = "", expected = ""] = row;
    if (action.trim() || expected.trim()) {
      if (!action.trim()) return `В строке ${rowNumber} пропущено действие.`;
      total += action.length + (steps.length ? 1 : 0);
      if (total > 50000 || expected.length > 50000)
        return "Сократите текст до 50 000 символов на сценарий и на каждое ожидание.";
      if (steps.length >= remaining) return `Слишком много строк. Можно добавить ещё ${remaining}.`;
      steps.push({ action, expected });
    }
    rowNumber++;
    row = [];
  }
  return steps;
}
