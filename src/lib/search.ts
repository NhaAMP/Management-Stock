/** Strip characters that would break PostgREST filter syntax. */
export function cleanSearch(input: string): string {
  return input.replace(/[,()%*\\"]/g, ' ').replace(/\s+/g, ' ').trim()
}
