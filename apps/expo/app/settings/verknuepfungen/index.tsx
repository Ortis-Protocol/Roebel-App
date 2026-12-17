import { Redirect, type Href } from 'expo-router';

/** Old address of the connections page (saved links); everything lives in one directory now. */
export default function VerknuepfungenScreen() {
  return <Redirect href={'/chat/settings/connections' as Href} />;
}
