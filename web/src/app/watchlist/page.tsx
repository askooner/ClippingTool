import { redirect } from "next/navigation";

// Moved in the app-shell redesign; keep old links working.
export default function Moved() {
  redirect("/feeds/sources");
}
