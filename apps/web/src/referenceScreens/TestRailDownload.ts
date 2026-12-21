export function downloadFile(name: string, data: Blob) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(data);
  try {
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadReport(name: string, data: unknown) {
  downloadFile(
    name + ".json",
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  );
}
