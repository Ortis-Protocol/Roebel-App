#!/usr/bin/env node
// Restaurants and businesses of an Ortis place from OpenStreetMap, as SQL for the Supabase MCP.
//
//   node scripts/seed-place-venues.mjs <ags> "<place name>" <slug-prefix> > venues.sql
//   node scripts/seed-place-venues.mjs 12068468 "Wittstock/Dosse" wittstock > venues.sql
//
// Rows are written with status 'seeded' (migration 20261228_venues_place_scope): only the
// Ortis client reads them, for users of that place. Rerunning is safe: source_url is unique.
//
// Legally safe by construction: facts only (name, address, phone, website, position), the
// description is our own sentence, no images, no opening hours (often stale in OSM), and
// source_url points at the OSM object, which the app shows as "Quelle".
// Data © OpenStreetMap contributors, ODbL.

const [ags, placeName, prefix] = process.argv.slice(2);
if (!/^\d{8}$/.test(ags ?? '') || !placeName || !/^[a-z0-9-]+$/.test(prefix ?? '')) {
  console.error('usage: seed-place-venues.mjs <ags> "<place name>" <slug-prefix>');
  process.exit(1);
}
if (ags === '13071124') {
  console.error('Röbel is curated by hand: seeded rows are for other places.');
  process.exit(1);
}

const GASTRO = { restaurant: 'Restaurant', cafe: 'Café', fast_food: 'Imbiss', pub: 'Kneipe', bar: 'Bar', biergarten: 'Biergarten', ice_cream: 'Eiscafé' };
const CUISINE = {
  german: 'deutsche Küche', italian: 'italienische Küche', pizza: 'Pizza', asian: 'asiatische Küche', indian: 'indische Küche',
  kebab: 'Döner', burger: 'Burger', greek: 'griechische Küche', chinese: 'chinesische Küche', vietnamese: 'vietnamesische Küche',
  steak_house: 'Steaks', fish: 'Fisch', regional: 'regionale Küche', turkish: 'türkische Küche', coffee_shop: 'Kaffee', cake: 'Kuchen',
  ice_cream: 'Eis', sushi: 'Sushi', thai: 'thailändische Küche',
};

/** OSM tag → [German label, businesses.category]. */
const KINDS = {
  'shop=supermarket': ['Supermarkt', 'einzelhandel'], 'shop=bakery': ['Bäckerei', 'einzelhandel'], 'shop=butcher': ['Fleischerei', 'einzelhandel'],
  'shop=pastry': ['Konditorei', 'einzelhandel'], 'shop=clothes': ['Bekleidungsgeschäft', 'einzelhandel'], 'shop=shoes': ['Schuhgeschäft', 'einzelhandel'],
  'shop=florist': ['Blumenladen', 'einzelhandel'], 'shop=doityourself': ['Baumarkt', 'einzelhandel'], 'shop=furniture': ['Möbelhaus', 'einzelhandel'],
  'shop=kitchen': ['Küchenstudio', 'einzelhandel'], 'shop=beverages': ['Getränkemarkt', 'einzelhandel'], 'shop=chemist': ['Drogerie', 'einzelhandel'],
  'shop=books': ['Buchhandlung', 'einzelhandel'], 'shop=jewelry': ['Juwelier', 'einzelhandel'], 'shop=electronics': ['Elektronikgeschäft', 'einzelhandel'],
  'shop=mobile_phone': ['Mobilfunkgeschäft', 'einzelhandel'], 'shop=tobacco': ['Tabakladen', 'einzelhandel'], 'shop=e-cigarette': ['E-Zigaretten-Geschäft', 'einzelhandel'],
  'shop=convenience': ['Lebensmittelgeschäft', 'einzelhandel'], 'shop=farm': ['Hofladen', 'einzelhandel'], 'shop=honey': ['Imkerei', 'einzelhandel'],
  'shop=mall': ['Einkaufszentrum', 'einzelhandel'], 'shop=car': ['Autohaus', 'einzelhandel'], 'shop=car_parts': ['Autoteilehandel', 'einzelhandel'],
  'shop=auction_house': ['Auktionshaus', 'einzelhandel'], 'shop=kiosk': ['Kiosk', 'einzelhandel'], 'shop=bicycle': ['Fahrradladen', 'einzelhandel'],
  'shop=toys': ['Spielwarengeschäft', 'einzelhandel'], 'shop=garden_centre': ['Gartencenter', 'einzelhandel'], 'shop=stationery': ['Schreibwarengeschäft', 'einzelhandel'],
  'shop=hairdresser': ['Friseur', 'dienstleistung'], 'shop=beauty': ['Kosmetikstudio', 'dienstleistung'], 'shop=travel_agency': ['Reisebüro', 'dienstleistung'],
  'shop=laundry': ['Wäscherei', 'dienstleistung'], 'shop=funeral_directors': ['Bestattungsinstitut', 'dienstleistung'],
  'shop=car_repair': ['Autowerkstatt', 'handwerk'], 'shop=tyres': ['Reifenservice', 'handwerk'],
  'shop=optician': ['Augenoptiker', 'gesundheit'], 'shop=hearing_aids': ['Hörakustiker', 'gesundheit'], 'shop=medical_supply': ['Sanitätshaus', 'gesundheit'],
  'amenity=pharmacy': ['Apotheke', 'gesundheit'], 'amenity=doctors': ['Arztpraxis', 'gesundheit'], 'amenity=dentist': ['Zahnarztpraxis', 'gesundheit'],
  'amenity=veterinary': ['Tierarztpraxis', 'gesundheit'], 'amenity=bank': ['Bank', 'dienstleistung'], 'amenity=fuel': ['Tankstelle', 'dienstleistung'],
  'amenity=cinema': ['Kino', 'kultur'], 'amenity=driving_school': ['Fahrschule', 'bildung'],
  'tourism=hotel': ['Hotel', 'tourismus'], 'tourism=guest_house': ['Pension', 'tourismus'], 'tourism=hostel': ['Herberge', 'tourismus'], 'tourism=camp_site': ['Campingplatz', 'tourismus'],
  'office=insurance': ['Versicherungsbüro', 'dienstleistung'], 'office=estate_agent': ['Immobilienbüro', 'immobilien'], 'office=lawyer': ['Anwaltskanzlei', 'dienstleistung'],
  'office=tax_advisor': ['Steuerberatung', 'dienstleistung'], 'office=accountant': ['Buchhaltungsbüro', 'dienstleistung'], 'office=company': ['Unternehmen', 'sonstiges'],
};

const query = `[out:json][timeout:90];
area["de:amtlicher_gemeindeschluessel"="${ags}"]->.a;
(
  nwr(area.a)["name"]["amenity"~"^(${Object.keys(GASTRO).join('|')})$"];
  nwr(area.a)["name"]["shop"];
  nwr(area.a)["name"]["craft"];
  nwr(area.a)["name"]["amenity"~"^(pharmacy|bank|doctors|dentist|veterinary|fuel|cinema|driving_school)$"];
  nwr(area.a)["name"]["tourism"~"^(hotel|guest_house|hostel|camp_site)$"];
  nwr(area.a)["name"]["office"~"^(insurance|estate_agent|lawyer|tax_advisor|accountant|company)$"];
);
out center tags;`;

const res = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'OrtisPlaceSeed/1.0' },
  body: `data=${encodeURIComponent(query)}`,
});
if (!res.ok) throw new Error(`Overpass antwortet mit ${res.status}`);
const { elements } = await res.json();

const q = (v) => (v == null || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const slugify = (s) =>
  s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
const httpsUrl = (v) => {
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
};
function address(t) {
  const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ') || t['addr:place'];
  if (!street) return null;
  const town = [t['addr:postcode'], t['addr:city'] ?? placeName].filter(Boolean).join(' ');
  return `${street}, ${town}`;
}

const restaurants = [];
const businesses = [];
for (const e of elements) {
  const t = e.tags ?? {};
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  const name = t.name?.trim();
  if (!name || lat == null || lng == null) continue;
  // Part of another venue (a camp site's reception), not a business of its own.
  if (t.amenity === 'reception_desk') continue;
  const common = {
    name: name.slice(0, 120),
    slug: `${prefix}-${slugify(name)}-${e.type[0]}${e.id.toString(36)}`,
    address: address(t),
    phone: t.phone ?? t['contact:phone'] ?? null,
    website: httpsUrl(t.website ?? t['contact:website']),
    lat, lng,
    source: `https://www.openstreetmap.org/${e.type}/${e.id}`,
  };
  if (GASTRO[t.amenity]) {
    const cuisine = (t.cuisine ?? '').split(';').map((c) => CUISINE[c.trim()]).filter(Boolean);
    const description = `${GASTRO[t.amenity]} in ${placeName}${cuisine.length ? `: ${cuisine.join(', ')}` : ''}.`;
    restaurants.push({ ...common, description });
    continue;
  }
  const key = ['shop', 'amenity', 'tourism', 'office'].map((k) => (t[k] ? `${k}=${t[k]}` : null)).find((k) => k && KINDS[k]);
  const kind = key ? KINDS[key] : t.craft ? [t.craft === 'photographer' ? 'Fotostudio' : 'Handwerksbetrieb', 'handwerk'] : t.shop ? ['Geschäft', 'einzelhandel'] : null;
  if (!kind) continue;
  businesses.push({ ...common, description: `${kind[0]} in ${placeName}.`, category: kind[1] });
}

const byName = (a, b) => a.name.localeCompare(b.name, 'de');
const out = [`-- ${placeName} (AGS ${ags}): ${restaurants.length} restaurants, ${businesses.length} businesses from OpenStreetMap, ${new Date().toISOString().slice(0, 10)}.`];
if (restaurants.length) {
  out.push(
    'insert into public.restaurants (name, slug, description, address, phone, website_url, latitude, longitude, background_color, status, place_ags, source_url) values',
    restaurants.sort(byName).map((r) => `  (${q(r.name)}, ${q(r.slug)}, ${q(r.description)}, ${q(r.address)}, ${q(r.phone)}, ${q(r.website)}, ${r.lat}, ${r.lng}, '#F5F5F4', 'seeded', '${ags}', ${q(r.source)})`).join(',\n'),
    'on conflict do nothing;',
  );
}
if (businesses.length) {
  out.push(
    'insert into public.businesses (name, slug, description, category, address, phone, website_url, latitude, longitude, status, place_ags, source_url) values',
    businesses.sort(byName).map((b) => `  (${q(b.name)}, ${q(b.slug)}, ${q(b.description)}, ${q(b.category)}, ${q(b.address)}, ${q(b.phone)}, ${q(b.website)}, ${b.lat}, ${b.lng}, 'seeded', '${ags}', ${q(b.source)})`).join(',\n'),
    'on conflict do nothing;',
  );
}
console.log(out.join('\n'));
