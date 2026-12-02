import { getFreshClipUrl } from "@/app/actions/projects";

/** Download a rendered clip. Throws (instead of saving an error file) if the
 * storage response isn't a video. */
export async function downloadClip(clipId: string, fallbackUrl: string | undefined | null, filename: string) {
  const url = (await getFreshClipUrl(clipId)) ?? fallbackUrl;
  if (!url) throw new Error("No video for this clip yet.");
  const res = await fetch(url);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("video/")) {
    throw new Error("The download link didn't work. Reload the page and try again.");
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5_000);
}
