import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import { noun, locale } from "./i18n/language.js";
export function formatResultCount(count: number) {
  return (
    count.toLocaleString(locale) +
    " " +
    noun(count, workspaceText.resultOne, workspaceText.resultFew, commonText.resultMany)
  );
}

export function formatDayCount(count: number) {
  return (
    count.toLocaleString(locale) +
    " " +
    noun(count, workspaceText.day, workspaceText.daysFew, commonText.daysMany)
  );
}
