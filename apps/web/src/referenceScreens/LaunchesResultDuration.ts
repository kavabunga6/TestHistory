import { language } from "../i18n/language.js";
import { commonText } from "../i18n/commonText.js";
import { resultText } from "../i18n/resultText.js";
export function formatResultDuration(duration: string): string {
  const minutesMatch = /^\s*(\d+)\s*m\s*(\d+)\s*s\s*$/i.exec(duration);
  if (minutesMatch !== null) {
    return commonText.minutesAndSeconds(minutesMatch[1], minutesMatch[2]);
  }

  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(ms|s)\s*$/i.exec(duration);
  if (match === null) {
    return duration === "n/a" ? "—" : duration;
  }
  return `${match[1]!.replace(/[.,]/, language === "ru" ? "," : ".")} ${match[2]!.toLowerCase() === "ms" ? resultText.ms : resultText.s}`;
}
