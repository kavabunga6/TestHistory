# Кейсы, планы и ручные прогоны через MCP

TestHistory принимает JSON-RPC 2.0 через стандартные потоки ввода и вывода. Каждый запрос занимает одну строку. Сначала узнайте ID проекта, затем создайте кейс, проверьте подборку через предварительный просмотр и начните прогон. Все операции работают с тем же API и хранилищем, что и веб-интерфейс.

## Запуск

В корне репозитория с установленными зависимостями выполните команды в PowerShell. Адрес в примере указывает на локальный API.

```powershell
npm.cmd run build -w @testhistory/contracts
npm.cmd run build -w @testhistory/mcp
$env:TESTHISTORY_API_URL = 'http://127.0.0.1:18080'
node apps/mcp/dist/server.js
```

Для подключения клиента укажите команду `node`, аргумент `apps/mcp/dist/server.js` и рабочий каталог в корне проекта. Передайте адрес API в `TESTHISTORY_API_URL`, а проектный токен в `TESTHISTORY_MCP_API_TOKEN` через защищённые переменные окружения клиента. Не вставляйте секрет в аргументы инструментов, URL, примеры или журналы. Токен используется только инструментами управления тестированием из этой инструкции.

При уже запущенном API в Docker Compose можно запускать процесс по запросу из корня проекта. Сервис `mcp` получает внутренний адрес API из `docker-compose.yml`. Флаг `-e` передаёт переменную из окружения без значения секрета в командной строке.

```sh
docker compose build mcp
docker compose run --rm -T --no-deps -e TESTHISTORY_MCP_API_TOKEN mcp
```

API проверяет доступ для каждого запроса. Для чтения и предварительного просмотра достаточно `test-cases:read`. Изменения кейсов, планов, прогонов и вех требуют `test-cases:write`. Список сохранённых фильтров требует `settings:read`, создание — `settings:write`. Для удаления нужны оба права, так как MCP сначала проверяет принадлежность фильтра проекту.

Для записи явно задайте адрес сервера или токен. При наличии только токена используется `http://127.0.0.1:18080`. Аргумент `apiUrl` не позволяет перенаправить запись или авторизованный запрос на другой сервер. HTTP-перенаправления отключены. Без токена запросы выполняются с доступом, который API даёт анонимному клиенту в данном окружении.

## Первые запросы

Отправьте запросы по одному. В `tools/list` доступны имена и JSON-схемы параметров, а `testhistory.discovery` показывает соответствующие REST-маршруты и права доступа. Ответ инструмента содержит JSON в `result.content[0].text`.

```jsonl
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"tms-example","version":"1"}}}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"testhistory.discovery","arguments":{}}}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"testhistory.test-cases.find","arguments":{"projectId":"PROJECT_ID","view":"current","q":"Оплата","thql":"tag = \"smoke\"","limit":10}}}
```

В следующих примерах каждая строка представляет только объект `params` для метода `tools/call`. Подставляйте реальные ID вместо `PROJECT_ID`, `CASE_ID` и других обозначений. Дожидайтесь ответа перед зависимым запросом.

## Кейс и его автотесты

Создайте кейс и найдите импортированные АТ по имени или ID. В `automationIds` передайте до 50 уникальных ID из этого же проекта. Первый АТ основной, его ID возвращается и в `automationId`. История ручного кейса объединяет попытки связанных АТ.

```jsonl
{"name":"testhistory.test-case.create","arguments":{"projectId":"PROJECT_ID","name":"Оплата картой","workflowStatus":"active","tags":["smoke"],"manualSteps":[{"action":"Подтвердить оплату","expected":"Открывается чек"}],"caseProperties":{"priority":"high","section":"Корзина","template":"steps"}}}
{"name":"testhistory.test-cases.find","arguments":{"projectId":"PROJECT_ID","view":"automation-targets","q":"payment"}}
{"name":"testhistory.test-case.update","arguments":{"projectId":"PROJECT_ID","testCaseId":"CASE_ID","automationIds":["AT_ANDROID","AT_IOS"]}}
{"name":"testhistory.test-case.get","arguments":{"projectId":"PROJECT_ID","testCaseId":"CASE_ID"}}
{"name":"testhistory.test-case.history","arguments":{"projectId":"PROJECT_ID","testCaseId":"CASE_ID","limit":10}}
```

В `test-case.update` передавайте только изменённые поля. Списки, `customFields` и `caseProperties` заменяются целиком при передаче. Для снятия всех привязок укажите `"automationIds":[]`. Чтобы отклонить правку устаревшей версии, передайте текущее `updatedAt` как `expectedUpdatedAt`. Архивируйте кейс через `"workflowStatus":"archived"`. Для восстановления верните `"active"` или `"draft"` по `previousWorkflowStatus`. Для добавления вложения передайте в `test-case.create` или `test-case.update` поле `caseFiles` и `confirm: true`. Весь список заменяется. Сохраните нужные файлы по их ID из `test-case.get`, укажите `stepIndex` с нуля для файлов шагов, опустите его для общих. Пустой список снимает все вложения. Новый файл передаётся как `{"name":"example.txt","mediaType":"text/plain","base64":"YWJj","stepIndex":0}`. MCP принимает переданные данные, не читает локальные пути и возвращает только метаданные. Скачать содержимое можно в интерфейсе или через REST.

## Динамика автоматизации

`testhistory.automation-coverage.get` читает проект с правом `test-cases:read`. Инструмент считает ручные кейсы со статусом `active` или `draft`. Кейс с одним или несколькими привязанными АТ учитывается один раз, независимо от числа запусков и их результата. Архивные кейсы и сами импортированные тесты исключены.

Запросите сводку за 30 дней, найдите кейсы без АТ и проверьте, где используется конкретный автотест. Последний пример строит отчёт только по кейсам с высоким приоритетом и выводит первыми кейсы с наибольшим числом привязок.

```jsonl
{"name":"testhistory.automation-coverage.get","arguments":{"projectId":"PROJECT_ID"}}
{"name":"testhistory.automation-coverage.get","arguments":{"projectId":"PROJECT_ID","days":30,"filter":"unlinked","q":"Оплата","limit":20,"offset":0}}
{"name":"testhistory.automation-coverage.get","arguments":{"projectId":"PROJECT_ID","days":7,"filter":"linked","q":"AT_ANDROID"}}
{"name":"testhistory.automation-coverage.get","arguments":{"projectId":"PROJECT_ID","thql":"priority = \"high\"","sort":"automationCount","order":"desc","limit":20}}
```

- `thql` задаёт выборку для всего отчёта. Выражение длиной от 1 до 4000 символов проверяется по свойствам кейса на каждую дату. Если приоритет повысили сегодня, в отчёт по высокому приоритету кейс попадёт с сегодняшнего дня. Без `thql` учитывается весь проект. См. [поддерживаемые поля](api.md#automation-coverage). Для проверки наличия привязки используйте `linked = true`. Запросы к полям результатов, например `status`, вернут ошибку API с кодом 400.
- `total`, `linked` и `unlinked` показывают число текущих кейсов в выборке, с привязками и без них. При `total > 0` доля автоматизированных кейсов равна `100 × linked / total`. При пустой выборке доля не определена.
- `series` содержит даты и значения `total` и `linked` за 7, 30 или 90 дней в порядке от ранней даты к сегодняшней. История строится по версиям кейсов на конец суток UTC. Сегодняшняя точка отражает текущее состояние. При `historyPartial: true` у отдельных точек стоит `partial: true`. В эти дни история версий неполна, учитывайте это при сравнении.
- `filter` принимает `all` по умолчанию, `linked` или `unlinked`. Поле `q` ищет по названию кейса, его ID или ID привязанного АТ. Поиск и фильтр меняют только `items` и `page`. Число найденных кейсов смотрите в `page.total`.
- `sort` сортирует список до разбиения на страницы. Доступны `name` (по умолчанию), `id`, `priority`, `section`, `assignee` и `automationCount` (число привязок). Порядок задаётся через `order` со значением `asc` (по умолчанию) или `desc`. Пустые значения идут в конце. При совпадении значений кейсы упорядочены по названию, затем по ID.
- В `items` для каждого кейса указаны `id`, `name`, список `automationIds` и, если заполнены, `section`, `priority`, `assignee`. Для подробностей передайте `id` как `testCaseId` в `testhistory.test-case.get`.

## Папки, библиотека и версии

В `testhistory.test-cases.find` параметр `folder` ограничивает выбор папкой и её поддеревом. Пустая строка выбирает кейсы без папки. `includeFolders: true` запрашивает список путей со счётчиками. Для перемещения меняется `caseProperties.section`. Сначала прочитайте актуальные свойства и сохраните остальные значения.

В библиотеке `kind: "step"` принимает одно действие с ожиданием, `kind: "template"` принимает содержимое шаблона. Создание и изменение требуют `confirm: true`. Архивирование сохраняет возможность восстановления. Результат `test-case-revisions.find` содержит список версий с авторами и временем, `test-case-revision.get` возвращает снимок полей. Сравнить разные версии можно во вкладке «Изменения» в веб-интерфейсе.

```jsonl
{"name":"testhistory.case-library.create","arguments":{"projectId":"PROJECT_ID","kind":"step","name":"Вход","content":{"manualSteps":[{"action":"Войти по PIN","expected":"Открыт профиль"}]},"confirm":true}}
{"name":"testhistory.case-library.find","arguments":{"projectId":"PROJECT_ID"}}
{"name":"testhistory.case-library.update","arguments":{"projectId":"PROJECT_ID","itemId":"ITEM_ID","archived":true,"confirm":true}}
{"name":"testhistory.test-case-revisions.find","arguments":{"projectId":"PROJECT_ID","testCaseId":"CASE_ID"}}
{"name":"testhistory.test-case-revision.get","arguments":{"projectId":"PROJECT_ID","testCaseId":"CASE_ID","revisionId":"REVISION_ID"}}
```

## Сохранённый фильтр и план

Поиск совмещает текст `q` и условие `thql` до разбивки на страницы. Для совместимости работают `query` вместо `q` и `aql` вместо `thql`. В одной паре задавайте только один параметр. Максимальная длина THQL — 4 000 символов.

```jsonl
{"name":"testhistory.thql-filter.create","arguments":{"projectId":"PROJECT_ID","name":"Критичные проверки","query":"tag = \"smoke\" and priority = \"high\""}}
{"name":"testhistory.thql-filters.find","arguments":{"projectId":"PROJECT_ID"}}
{"name":"testhistory.test-plan.preview","arguments":{"projectId":"PROJECT_ID","selector":{"thql":"tag = \"smoke\" and priority = \"high\""}}}
{"name":"testhistory.test-plan.create","arguments":{"projectId":"PROJECT_ID","name":"Ежедневные проверки","selector":{"thql":"tag = \"smoke\" and priority = \"high\""}}}
{"name":"testhistory.test-plans.find","arguments":{"projectId":"PROJECT_ID","status":"active"}}
{"name":"testhistory.test-plan.get","arguments":{"projectId":"PROJECT_ID","planId":"PLAN_ID"}}
```

Динамический план хранит сам запрос из `filter.query`. Состав пересчитывается при старте каждого прогона. Изменение сохранённого фильтра не меняет план. Для статического состава передайте `testCaseIds`. Если указать несколько условий в `selector`, они действуют одновременно. При наличии `tags` достаточно совпадения хотя бы с одним тегом. Архивные кейсы исключаются.

```jsonl
{"name":"testhistory.test-plan.preview","arguments":{"projectId":"PROJECT_ID","selector":{"testCaseIds":["CASE_ID","SECOND_CASE_ID"]}}}
{"name":"testhistory.test-plan.update","arguments":{"projectId":"PROJECT_ID","planId":"PLAN_ID","selector":{"testCaseIds":["CASE_ID","SECOND_CASE_ID"]}}}
```

Для изменения запроса сохранённого фильтра создайте новый фильтр и проверьте его. API поддерживает создание и удаление. После подтверждения можно удалить прежний фильтр через `testhistory.thql-filter.delete` с `projectId`, `filterId` и `"confirm":true`. MCP разрешает удалять только проектные фильтры кейсов этого проекта.

## Веха и прогон

Для начала прогона укажите один источник состава, `testPlanId` или `selector`. Созданный прогон сохраняет снимок кейсов, до 10 000 за один прогон. Последующие изменения плана не меняют этот снимок.

```jsonl
{"name":"testhistory.milestone.create","arguments":{"projectId":"PROJECT_ID","name":"Релиз 2.0","dueDate":"2027-03-15"}}
{"name":"testhistory.milestones.find","arguments":{"projectId":"PROJECT_ID"}}
{"name":"testhistory.test-run.create","arguments":{"projectId":"PROJECT_ID","name":"Регресс 2.0","testPlanId":"PLAN_ID","milestoneId":"MILESTONE_ID"}}
{"name":"testhistory.test-runs.find","arguments":{"projectId":"PROJECT_ID","milestoneId":"MILESTONE_ID"}}
{"name":"testhistory.test-run.get","arguments":{"projectId":"PROJECT_ID","runId":"RUN_ID","limit":20}}
{"name":"testhistory.test-run.update","arguments":{"projectId":"PROJECT_ID","runId":"RUN_ID","caseId":"CASE_ID","result":"passed","comment":"Чек сформирован"}}
{"name":"testhistory.test-run.update","arguments":{"projectId":"PROJECT_ID","runId":"RUN_ID","status":"closed"}}
{"name":"testhistory.milestone.update","arguments":{"projectId":"PROJECT_ID","milestoneId":"MILESTONE_ID","status":"closed"}}
```

Допустимые результаты — `untested`, `passed`, `failed`, `blocked`, `skipped`. Для изменения результата или комментария нужен `caseId` из самого прогона. Закрытый прогон сначала откройте отдельной командой с `"status":"open"`. Для снятия привязки к вехе передайте `"milestoneId":null` в `test-run.update`. Поле `"dueDate":null` в `milestone.update` очищает дату.

## Страницы и ошибки

- В `test-cases.find` и `test-case.history` задавайте `limit` до 500. В `test-case.get` отображается до 100 точек истории. Для остальных используйте `test-case.history`.
- В `automation-coverage.get` по умолчанию `limit=100` и `offset=0`, максимум 500 кейсов за запрос. Пока `page.hasMore` истинно, передавайте `page.offset + page.returned` как следующий `offset` с тем же запросом, фильтрами и сортировкой.
- В остальных списках и предварительном просмотре по умолчанию 20 записей, максимум 200. Передайте значение `page.nextCursor` в `cursor` следующего вызова. Список планов возвращает `nextCursor` на верхнем уровне.
- Список прогонов показывает число кейсов `totalCases`. Детали прогона содержат `casesPage.nextCursor`. В статическом плане следуйте `testCaseIdsPage.nextCursor` через `test-plan.get`. Перед заменой `selector` прочитайте все страницы.
- Ошибка аргументов возвращает JSON-RPC `-32602` до записи. При отказе API инструмент возвращает `status: "error"` и HTTP-код в `code`, при проблемах связи — `status: "unavailable"`. Проверьте состояние объекта перед повтором записи, поскольку ответ мог потеряться после сохранения.
