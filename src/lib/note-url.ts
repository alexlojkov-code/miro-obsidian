/** Ссылка, которой карточка заметки помечена на доске (элемент embeddable). Наружу не ведёт. */
export const NOTE_URL_PREFIX = "https://note.local/";
export const noteUrl = (id: string) => NOTE_URL_PREFIX + id;
export function noteIdFromUrl(link: string | null | undefined): string | null {
  if (!link || !link.startsWith(NOTE_URL_PREFIX)) return null;
  const id = link.slice(NOTE_URL_PREFIX.length).split(/[/?#]/)[0];
  return /^[\w-]{6,64}$/.test(id) ? id : null;
}
