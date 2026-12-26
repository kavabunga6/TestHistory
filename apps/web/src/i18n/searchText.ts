import { message, text } from "./language.js";

export const searchText = {
  filterSaveError: text(
    "Не удалось сохранить изменения фильтра.",
    "Could not save filter changes."
  ),
  filterLocalOnly: text(
    "Нет связи с сервером. Личный фильтр сохранён только в этом браузере.",
    "Server unavailable. The personal filter was saved in this browser only."
  ),
  scopeUnavailable: text(
    "Доступ к выбранному уровню изменился. Выберите другой уровень.",
    "Your access has changed. Choose another visibility level."
  ),
  activeResultsOutsideQuarantine: text(
    "Активные результаты без карантина.",
    "Active results outside quarantine."
  ),
  availableFilters: text("Доступные фильтры", "Available filters"),
  checkoutScenariosCurrentProject: text(
    "Checkout-сценарии текущего проекта.",
    "Checkout scenarios in the current project."
  ),
  chooseWhichPresetsShowOr: text(
    "Настройте видимые пресеты или сохраните текущий запрос.",
    "Choose which presets to show or save the current query."
  ),
  closeFilterSettings: text("Закрыть настройки фильтров", "Close filter settings"),
  configureQuickFilters: text("Настроить быстрые фильтры", "Configure quick filters"),
  createFilter: text("Создать фильтр", "Create filter"),
  defectTitleOrThqlQuery: text("Название дефекта или THQL запрос", "Defect title or THQL query"),
  defectsLinkedActiveFailures: text(
    "Дефекты, связанные с активными падениями.",
    "Defects linked to active failures."
  ),
  defectsUnderQuarantine: text("Дефекты с карантином.", "Defects under quarantine."),
  deleteFilter: message("Удалить фильтр {0}", "Delete filter {0}"),
  exampleMyCheckoutFailures: text(
    "Например: Мои checkout падения",
    "For example, My checkout failures"
  ),
  failuresRuntimeErrorsExcludingPassed: text(
    "Падения и runtime-ошибки без успешных и пропущенных результатов.",
    "Failures and runtime errors, excluding passed and skipped results."
  ),
  filterQueryInThql: text("THQL запрос фильтра", "Filter query in THQL"),
  filters: text("Фильтры", "Filters"),
  filtersConfigureQuickFilters: text(
    "Фильтры: настроить быстрые фильтры",
    "Filters: configure quick filters"
  ),
  global: text("Глобальный", "Global"),
  launchNameOrThqlQuery: text("Название запуска или THQL запрос", "Launch name or THQL query"),
  launchesAreStillOpen: text("Запуски с открытым состоянием.", "Launches that are still open."),
  launchesCurrentDevelopmentBranch: text(
    "Запуски текущей ветки разработки.",
    "Launches for the current development branch."
  ),
  level: text("Уровень", "Level"),
  mine: text("Мои", "Mine"),
  nameIdOrThql: text("Название, ID или THQL", "Name, ID or THQL"),
  noSavedFiltersYet: text("Сохранённых фильтров пока нет.", "No saved filters yet."),
  open: text("Открытые", "Open"),
  personal: text("Личный", "Personal"),
  problemResultsSelectedLaunch: text(
    "Проблемные результаты выбранного запуска.",
    "Problem results in the selected launch."
  ),
  problems: text("Проблемные", "Problems"),
  projectSmokeTests: text("Smoke-проверки проекта.", "Project smoke tests."),
  quarantinedResults: text("Результаты в карантине.", "Quarantined results."),
  quickFilters: text("Быстрые фильтры", "Quick filters"),
  saveQueryOneAvailableVisibility: text(
    "Сохраните запрос с доступным для вас уровнем видимости.",
    "Save the query with one of your available visibility levels."
  ),
  searchDefectsWithThql: text("THQL поиск дефектов", "Search defects with THQL"),
  searchLaunchResultsThql: text(
    "THQL поиск результатов запуска",
    "Search launch results with THQL"
  ),
  searchLaunchesWithThql: text("THQL поиск запусков", "Search launches with THQL"),
  searchTestCasesThql: text("THQL поиск тест-кейсов", "Search test cases with THQL"),
  selectedFiltersWillAppearNext: text(
    "Выбранные фильтры будут доступны рядом со строкой поиска.",
    "Selected filters will appear next to the search box."
  ),
  showBelowSearch: text("Показывать под поиском", "Show below search"),
  showFilter: message("Показывать фильтр {0}", "Show filter {0}"),
  showMoreFilters: text("Показать остальные фильтры", "Show more filters"),
  testCasesWhereIAm: text(
    "Кейсы, где я исполнитель или участник.",
    "Test cases where I am the assignee or a participant."
  ),
  testNameOrThqlQuery: text("Название теста или THQL запрос", "Test name or THQL query"),
  thqlFilterName: text("Название THQL фильтра", "THQL filter name"),
  thqlFilterVisibility: text("Уровень видимости THQL фильтра", "THQL filter visibility"),
  thqlFilters: text("Фильтры THQL", "THQL filters"),
  thqlQuery: text("THQL запрос", "THQL query"),
  thqlQueryLanguageFilteringResults: text(
    'THQL — язык поиска по условиям. Например: status = "failed".',
    'THQL is a query language for filtering results. For example, status = "failed".'
  ),
  thqlSearch: text("THQL поиск", "THQL search"),
  validThqlQuery: text("THQL запрос корректен", "Valid THQL query")
} as const;
