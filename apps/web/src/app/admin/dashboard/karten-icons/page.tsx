import { listMapIcons, listMapMarkerEntities } from "@/app/actions/map-icons";
import { MapIconsTable } from "./_components/map-icons-table";

export const dynamic = "force-dynamic";

export default async function MapIconsAdminPage() {
  const [entities, icons] = await Promise.all([listMapMarkerEntities(), listMapIcons()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Karten-Icons</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Alles, was auf der Karte in der App einen Pin bekommt. Der Pin zeigt das Logo des
          Eintrags oder, wenn es keins gibt, das passende Icon. Hier kannst du je Pin ein anderes
          Icon wählen oder ein eigenes Bild hochladen, das rund zugeschnitten erscheint.
        </p>
      </div>
      <MapIconsTable entities={entities} icons={icons} />
    </div>
  );
}
