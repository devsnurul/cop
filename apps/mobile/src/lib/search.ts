/** Every word must be there, in any order, whatever the case. */
export const matches = (text: string, search: string) => {
  const inside = text.toLocaleLowerCase();
  return search.toLocaleLowerCase().split(/\s+/).every((word) => inside.includes(word));
};
