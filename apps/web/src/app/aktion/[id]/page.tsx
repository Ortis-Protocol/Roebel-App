import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignWithSupporters } from "@/lib/org-campaigns-server";
import { videoEmbedUrl } from "@/lib/org-campaigns";
import { SupportBox } from "./support-box";

export const dynamic = "force-dynamic";

function euro(cents: number): string {
  return `${(cents / 100).toLocaleString("de-DE", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;
}

async function load(id: string) {
  return campaignWithSupporters(createAdminClient(), id);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const r = await load((await params).id);
  if (!r) return { title: "Aktion nicht gefunden" };
  const title = `${r.campaign.title} – ${r.campaign.org_name}`;
  const description = `${euro(r.campaign.raised_cents)} von ${euro(r.campaign.goal_cents)} gesammelt. Jetzt unterstützen.`;
  const cover = r.campaign.media?.find((m) => m.type === "image")?.url;
  return { title, description, openGraph: { title, description, images: [cover ?? "/illustration/campaign.webp"] } };
}

// Public page of an Unterstützen-Aktion: shared links land here, no account needed.
export default async function CampaignPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ abgebrochen?: string }>;
}) {
  const r = await load((await params).id);
  if (!r) notFound();
  const { campaign: c, supporters } = r;
  const { abgebrochen } = await searchParams;
  const media = c.media ?? [];
  return (
    <main className="min-h-screen bg-stone-50 px-4 py-10 text-stone-900">
      <div className="mx-auto w-full max-w-lg space-y-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          {media.length ? (
            <div className="-mx-6 -mt-6 mb-5 flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-t-2xl">
              {media.map((m, i) => {
                const embed = m.type === "video" ? videoEmbedUrl(m.url) : null;
                return (
                  <div key={i} className="aspect-[4/3] w-full shrink-0 snap-center bg-stone-100">
                    {m.type === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.url} alt="" className="h-full w-full object-cover" />
                    ) : embed ? (
                      <iframe src={embed} title="Video" className="h-full w-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
                    ) : (
                      <video src={m.url} controls playsInline className="h-full w-full bg-black object-contain" />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/illustration/campaign.webp" alt="" className="mx-auto mb-4 h-32 w-32" />
          )}
          {media.length > 1 ? <p className="-mt-3 mb-4 text-center text-xs text-stone-400">Wischen für mehr ({media.length})</p> : null}
          <p className="text-sm text-stone-500">{c.org_name}</p>
          <h1 className="mt-1 text-2xl font-semibold">{c.title}</h1>
          <div className="mt-5">
            <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
              <div className="h-full rounded-full bg-[#00498B]" style={{ width: `${Math.max(c.percent, c.raised_cents ? 2 : 0)}%` }} />
            </div>
            <p className="mt-2 text-sm">
              <span className="font-semibold">{euro(c.raised_cents)}</span>
              <span className="text-stone-500"> von {euro(c.goal_cents)} · {c.supporter_count} {c.supporter_count === 1 ? "Unterstützer:in" : "Unterstützer:innen"}</span>
              {c.days_left !== null && c.open ? <span className="text-stone-500"> · noch {c.days_left} {c.days_left === 1 ? "Tag" : "Tage"}</span> : null}
            </p>
          </div>
          {c.description ? <p className="mt-5 whitespace-pre-line text-[15px] leading-relaxed text-stone-700">{c.description}</p> : null}
        </div>

        {abgebrochen ? <p className="text-center text-sm text-stone-500">Abgebrochen, es wurde nichts abgebucht.</p> : null}

        {c.open && c.payments_ready ? (
          <SupportBox campaignId={c.id} orgName={c.org_name} />
        ) : (
          <p className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-stone-600">
            {c.open ? "Unterstützen ist gerade nicht möglich." : "Diese Aktion ist beendet. Danke an alle, die unterstützt haben!"}
          </p>
        )}

        {supporters.length ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6">
            <h2 className="mb-3 font-semibold">Unterstützt von</h2>
            <ul className="space-y-3">
              {supporters.map((s, i) => (
                <li key={i} className="text-sm">
                  <span className="font-medium">{s.name}</span>
                  {s.message ? <span className="text-stone-600"> – „{s.message}“</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </main>
  );
}
