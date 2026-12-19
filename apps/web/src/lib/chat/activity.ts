// What the agent is doing while a tool runs, as a short German line for the app's working indicator.
const LABELS: Record<string, string> = {
  web_search: "Sucht im Web",
  fetch_url: "Liest eine Webseite",
  search_roebel: "Durchsucht die App",
  list_events: "Schaut in den Veranstaltungen nach",
  get_event: "Schaut in den Veranstaltungen nach",
  list_orgs: "Sucht Vereine und Betriebe",
  get_org: "Sucht Vereine und Betriebe",
  list_news: "Liest die Nachrichten",
  get_news_article: "Liest die Nachrichten",
  list_feed_posts: "Liest den Austausch",
  list_marketplace: "Schaut im Marktplatz nach",
  list_deals: "Sucht Angebote",
  get_menu: "Schaut in die Mittagskarten",
  list_proposals: "Schaut in die Bürgerumfragen",
  abfallkalender: "Schaut in den Abfallkalender",
  rat_suche: "Durchsucht die Ratsunterlagen",
  rat_sitzungen: "Durchsucht die Ratsunterlagen",
  rat_vorgang: "Durchsucht die Ratsunterlagen",
  submit_event: "Bereitet die Veranstaltung vor",
  create_org_event: "Bereitet die Veranstaltung vor",
  create_listing: "Bereitet die Anzeige vor",
  create_feed_post: "Bereitet den Beitrag vor",
  generate_image: "Bereitet das Bild vor",
  write_file: "Schreibt eine Datei",
  update_file: "Schreibt eine Datei",
};

export function activityLabel(tool: string): string | null {
  return LABELS[tool] ?? null;
}
