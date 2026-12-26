import { message, text } from "./language.js";

export const launchCommonText = {
  allResultsWithIssues: text("Все проблемные", "All results with issues"),
  build: text("Сборка", "Build"),
  compare: text("Сравнить", "Compare"),
  history: message("{0} (история)", "{0} (history)"),
  launchComparison: text("Сравнение запусков", "Launch comparison"),
  nextPage: text("Следующая страница", "Next page"),
  noLaunchesFound: text("Запуски не найдены", "No launches found"),
  passed: text("Успешные", "Passed"),
  previousPage: text("Предыдущая страница", "Previous page"),
  scrollTabsLeft: text("Прокрутить вкладки влево", "Scroll tabs left"),
  scrollTabsRight: text("Прокрутить вкладки вправо", "Scroll tabs right")
} as const;
