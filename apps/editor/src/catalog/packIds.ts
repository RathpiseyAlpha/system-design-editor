// The names of the technology catalogs, on their own: state and file code needs only these, never the icon files in packs.ts.
export type PackId = 'generic' | 'aws' | 'oss';
export const PACKS: { id: PackId; name: string }[] = [
  { id: 'generic', name: 'Generic' },
  { id: 'aws', name: 'AWS' },
  { id: 'oss', name: 'Open source' },
];
export const isPack = (v: string): v is PackId => PACKS.some((p) => p.id === v);
