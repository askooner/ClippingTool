import { logout } from "@/app/actions/auth";
import { getTypefullyStatus } from "@/app/actions/integrations";
import { getPreferences } from "@/app/actions/preferences";
import { AccountDangerZone } from "@/components/account-danger-zone";
import { Page } from "@/components/app-shell";
import { DefaultsForm } from "@/components/defaults-form";
import { TypefullyIntegration } from "@/components/typefully-integration";
import { createClient } from "@/lib/supabase/server";
import { btn } from "@/lib/ui";

export default async function SettingsPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();

  const [{ data: projects }, prefs, typefully] = await Promise.all([
    sb.from("projects").select("id, clips(id, render_status)"),
    getPreferences(),
    getTypefullyStatus(),
  ]);
  const episodes = projects?.length ?? 0;
  const rendered = (projects ?? []).reduce(
    (acc, p) => acc + (p.clips?.filter((c) => c.render_status === "done").length ?? 0),
    0,
  );

  return (
    <Page title="Settings" width="narrow" register="working">
      <div className="flex flex-col gap-6">
        <Section
          title="Defaults"
          hint="What every new episode and render starts with. You can still change both on each one."
        >
          <DefaultsForm
            initialClipLength={prefs.default_clip_length}
            initialStyle={prefs.default_style}
          />
        </Section>

        <Section title="Connections" hint="Send a clip's caption to a scheduler as a draft.">
          <TypefullyIntegration
            connected={typefully.connected}
            connectedAt={typefully.connectedAt ?? null}
          />
        </Section>

        <Section title="Account">
          <dl className="grid gap-5 sm:grid-cols-2">
            <Field label="Email" value={user?.email ?? "—"} />
            <Field label="Plan" value="Beta · free" />
            <Field
              label="Member since"
              value={
                user
                  ? new Date(user.created_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })
                  : "—"
              }
            />
            <Field label="Usage" value={`${episodes} episodes · ${rendered} clips rendered`} />
          </dl>
          <form action={logout} className="mt-6 border-t border-ce-rule pt-5">
            <button type="submit" className={btn.secondaryM}>
              Sign out
            </button>
          </form>
        </Section>

        <AccountDangerZone email={user?.email ?? ""} />
      </div>
    </Page>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[10px] border border-ce-rule bg-ce-surface p-5 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {hint ? <p className="mt-1 text-[13px] text-ce-ink-3">{hint}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-ce-ink-3">{label}</dt>
      <dd className="mt-0.5 break-words text-[15px] text-white">{value}</dd>
    </div>
  );
}
