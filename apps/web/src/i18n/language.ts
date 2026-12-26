export type Language = "ru" | "en";
const languageKey = "testhistory.language.v1";

function initialLanguage(): Language {
  try {
    return window.localStorage.getItem(languageKey) === "en" ? "en" : "ru";
  } catch {
    // Includes server rendering and browsers with storage disabled.
    return "ru";
  }
}

// A document has a single locale, including lazy screens and cached formatter instances.
export const language = initialLanguage();
export const locale = language === "en" ? "en-US" : "ru-RU";
const plurals = new Intl.PluralRules(locale);

export function changeLanguage(next: Language): boolean {
  try {
    window.localStorage.setItem(languageKey, next);
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export function text(ru: string, en: string): string {
  return language === "en" ? en : ru;
}

type ArgumentsFor<
  S extends string,
  Args extends unknown[] = []
> = S extends `${string}{${Args["length"]}}${string}` ? ArgumentsFor<S, [...Args, unknown]> : Args;

export function message<S extends string>(ru: S, en: string) {
  const pattern = text(ru, en);
  return (...args: ArgumentsFor<S>) =>
    pattern.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)]));
}

export function noun(count: number, one: string, few: string, many: string): string {
  const form = plurals.select(count);
  if (form === "one") return one;
  return form === "few" ? few : many;
}

// Matching includes both translations so that saved searches survive a language change.
export function searchable(ru: string, en: string) {
  return { ru, label: text(ru, en), terms: ru + " " + en } as const;
}
