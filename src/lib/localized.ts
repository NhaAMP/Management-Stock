export function localName(
  name: string,
  nameKm: string | null | undefined,
  lang: 'en' | 'km',
): string {
  return lang === 'km' && nameKm ? nameKm : name
}
