/** Hands the person a text file. */
export function saveText(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })), a = document.createElement("a");
  a.href = url; a.download = name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100) || "song.txt";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
