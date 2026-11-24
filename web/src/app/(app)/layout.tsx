import { redirect } from "next/navigation";

import { countNewIncoming } from "@/app/actions/incoming";
import { AppShell } from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const [newFeedCount, jobs] = await Promise.all([
    countNewIncoming(),
    sb
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .in("status", ["pending", "analyzing", "rendering"]),
  ]);

  return (
    <AppShell
      email={user.email ?? ""}
      newFeedCount={newFeedCount}
      activeJobs={jobs.count ?? 0}
    >
      {children}
    </AppShell>
  );
}
