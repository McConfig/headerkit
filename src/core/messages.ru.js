/**
 * Русские сообщения интерфейса HeaderKit.
 *
 * Это единственный источник текстов. Скрипт `npm run i18n:gen` собирает из
 * него `_locales/ru/messages.json`, который использует Chrome, а тест
 * `tests/i18n.test.js` проверяет, что файлы не разошлись.
 *
 * Правила:
 * - `message` — текст, который видит пользователь;
 * - `$1`, `$2` — подстановки, передаются вторым аргументом `t()`;
 * - названия протоколов (`HK_*`), имена ключей хранилища и console-логи
 *   остаются английскими: это внутренние идентификаторы, а не интерфейс.
 */
export const locale = 'ru';

export const messages = {
  extName: { message: 'HeaderKit' },
  extNameDev: { message: 'HeaderKit (Dev)' },
  extDescription: {
    message: 'Лёгкий редактор HTTP-заголовков: наборы, условия запросов, импорт и экспорт JSON. Без рекламы и трекинга.'
  },

  // Верхняя панель и набор
  themeSwitchToLight: { message: 'Включить светлую тему' },
  presetsButton: { message: 'Пресеты' },
  presetsTitle: { message: 'Пресеты заголовков' },
  presetsBody: { message: 'Выберите готовый набор — заголовки добавятся в текущий набор.' },
  presetCors: { message: 'CORS (ответ)' },
  presetCorsDesc: {
    message: 'Разрешает кросс-доменные запросы: Allow-Origin, методы, заголовки и Max-Age.'
  },
  presetAuth: { message: 'Authorization (запрос)' },
  presetAuthDesc: {
    message: 'Добавляет Authorization: Bearer <токен> — замените токен на свой.'
  },
  presetCacheRequest: { message: 'Без кэша — запрос' },
  presetCacheRequestDesc: { message: 'Cache-Control: no-cache и Pragma: no-cache в запросе.' },
  presetCacheResponse: { message: 'Без кэша — ответ' },
  presetCacheResponseDesc: {
    message: 'Cache-Control: no-store, no-cache, must-revalidate, Pragma и Expires: 0 в ответе.'
  },
  presetUserAgent: { message: 'User-Agent (запрос)' },
  presetUserAgentDesc: { message: 'Современный User-Agent Chrome для запроса.' },
  dynamicPreview: { message: 'Динамическое значение' },
  refreshDynamic: { message: 'Пересчитать' },
  themeSwitchToDark: { message: 'Включить тёмную тему' },
  importJson: { message: 'Импорт' },
  exportJson: { message: 'Экспорт' },
  importJsonTitle: { message: 'Импортировать наборы из JSON' },
  exportJsonTitle: { message: 'Экспортировать текущий набор в JSON' },
  imported: { message: 'Набор импортирован' },
  importedSets: { message: 'Импортировано наборов: $1' },
  exported: { message: 'Файл сохранён' },
  importFailed: { message: 'Не удалось импортировать набор' },
  exportAllSets: { message: 'Экспортировать все наборы' },
  undoImport: { message: 'Отменить импорт' },
  importUndone: { message: 'Импорт отменён' },
  importUndoFailed: { message: 'Не удалось отменить импорт' },
  nothingToUndo: { message: 'Нет импорта для отмены' },
  importNoSets: { message: 'В файле нет наборов' },
  importTooManySets: { message: 'В файле не может быть больше $1 наборов' },
  importConflictTitle: { message: 'Совпадения имён наборов' },
  importConflictBody: {
    message: 'Имена некоторых наборов совпадают с уже существующими. Выберите действие для каждого имени:'
  },
  importConflictReplace: { message: 'Заменить существующий' },
  importConflictRename: { message: 'Импортировать с новым именем' },
  importConflictCopy: { message: 'Добавить копию' },
  importConfirm: { message: 'Импортировать' },
  importCancel: { message: 'Отмена' },
  importInvalidJson: { message: 'Файл не является корректным JSON' },
  importUnsupportedFormat: { message: 'Формат файла не поддерживается' },
  importFileTooLarge: { message: 'Файл больше $1 КБ' },
  importNoHeaders: { message: 'В файле нет заголовков' },
  importInvalidHeader: { message: 'Некорректный заголовок «$1»: $2' },
  importInvalidCondition: { message: 'Некорректное условие «$1»: $2' },
  save: { message: 'Сохранить' },
  profileNameLabel: { message: 'Имя профиля' },
  resume: { message: 'Продолжить' },
  pause: { message: 'Пауза' },
  reorderBarLabel: { message: 'Изменить порядок заголовков' },
  undo: { message: 'Отменить' },
  done: { message: 'Готово' },

  // Баннер паузы
  pausedStrong: { message: 'Пауза.' },
  pausedNoApply: { message: 'Заголовки не применяются.' },
  pausedOtherProfiles: { message: 'Другие профили остаются активны: $1.' },

  // Заголовки
  moveHeader: { message: 'Переместить заголовок $1' },
  dragReorderHint: { message: 'Перетащите или используйте стрелки' },
  toggleHeader: { message: 'Включить или выключить заголовок' },
  headerNamePlaceholder: { message: 'Имя' },
  headerNameLabel: { message: 'Имя заголовка' },
  headerValuePlaceholder: { message: 'Значение' },
  headerValueLabel: { message: 'Значение заголовка' },
  deleteHeader: { message: 'Удалить заголовок' },
  delete: { message: 'Удалить' },
  overriddenBy: { message: 'Переопределено профилем «$1» на совпадающих запросах' },
  addNote: { message: 'Добавить заметку…' },
  noteForHeader: { message: 'Заметка к заголовку $1' },
  expandHeader: { message: 'Показать направление и операцию заголовка' },
  expandHeaderHint: { message: 'Показать или скрыть направление и операцию' },

  // Фильтры запросов
  requestFiltersLabel: { message: 'Фильтры запросов' },
  appliesTo: { message: 'Применяется к' },
  allRequests: { message: 'Все запросы' },
  currentHost: { message: 'Текущий хост' },
  domainAndSubdomains: { message: 'Домен и поддомены' },
  currentUrlPrefix: { message: 'Текущий префикс URL' },
  recommendedFilterValues: { message: 'Рекомендуемые значения фильтра' },
  fromThisPage: { message: 'С этой страницы' },
  toggleFilter: { message: 'Включить или выключить фильтр' },
  filterPlaceholder: { message: 'Домен, URL, маска или регулярное выражение' },
  requestFilterLabel: { message: 'Фильтр запросов' },
  deleteFilter: { message: 'Удалить фильтр' },
  filtersPerProfileLimit: { message: 'Не больше $1 фильтров на профиль' },
  tagPaused: { message: 'Пауза' },
  activeOnThisTab: { message: 'Действует на этой вкладке' },
  notOnThisTab: { message: 'Не действует на этой вкладке' },
  activeWithRegex: { message: 'Действует по регулярному выражению' },

  // Наборы, условия и заметки
  setMenuHeading: { message: 'Набор' },
  conditionsLabel: { message: 'Условия применения' },
  addCondition: { message: 'Условие' },
  toggleCondition: { message: 'Включить или выключить условие' },
  conditionPlaceholder: { message: 'Домен, URL, маска или регулярка' },
  conditionLabel: { message: 'Условие применения' },
  deleteCondition: { message: 'Удалить условие' },

  // Проверка URL
  testUrlLink: { message: 'Проверить URL' },
  urlTestHeading: { message: 'Проверка URL' },
  closeUrlTest: { message: 'Закрыть проверку URL' },
  close: { message: 'Закрыть' },
  urlPlaceholder: { message: 'https://api.example.com/path' },
  urlToTest: { message: 'URL для проверки' },
  test: { message: 'Проверить' },
  testing: { message: 'Проверяем…' },
  testUrlTooLong: { message: 'URL для проверки длиннее $1 символов' },
  enterValidUrl: { message: 'Введите корректный URL или домен' },
  testMethodLabel: { message: 'Метод запроса' },
  testResourceTypeLabel: { message: 'Тип ресурса' },
  testPageLabel: { message: 'URL страницы (инициатор)' },
  testPagePlaceholder: { message: 'https://example.com/ (необязательно)' },
  matchesAllRequests: { message: 'Совпадает со всеми запросами — активных фильтров нет' },
  matchedByOne: { message: 'Совпадает по 1 правилу' },
  matchedByMany: { message: 'Совпадает по правилам: $1' },
  noRuleMatches: { message: 'Ни одно правило не совпадает с этим URL' },
  testerFiredSets: { message: 'Срабатывающие наборы' },
  testerFinalHeaders: { message: 'Итоговые заголовки' },
  testerNoHeaders: { message: 'Заголовки не добавляются' },
  testerConflicts: { message: 'Конфликты' },
  testerNoConflicts: { message: 'Конфликтов нет' },
  testerConflictLine: { message: '$1: «$2» = $3 → победит «$4» = $5' },
  testerConditionAllRequests: { message: 'Все запросы' },
  requestDirection: { message: 'Запрос' },
  responseDirection: { message: 'Ответ' },
  regexTestingUnavailable: { message: 'Проверка регулярного выражения недоступна' },
  filterTooComplex: { message: 'Фильтр слишком сложный для безопасной проверки' },

  // Ограничения условий
  constraintsToggle: { message: 'Дополнительные ограничения' },
  constraintsNone: { message: 'Без дополнительных ограничений' },
  methodsLabel: { message: 'Методы запроса' },
  resourceTypesLabel: { message: 'Типы ресурсов' },
  partyLabel: { message: 'Домен запроса' },
  partyAny: { message: 'Любой домен' },
  partyFirst: { message: 'Свой домен' },
  partyThird: { message: 'Сторонний домен' },
  excludedDomainsLabel: { message: 'Исключить домены' },
  excludedDomainsPlaceholder: { message: 'example.com, *.other.com' },
  excludedDomainsHint: { message: 'Через запятую; поддомены учитываются автоматически' },
  excludedShort: { message: 'кроме' },
  resourceMainFrame: { message: 'Страница' },
  resourceSubFrame: { message: 'Фрейм' },
  resourceStylesheet: { message: 'Стили' },
  resourceScript: { message: 'Скрипт' },
  resourceImage: { message: 'Изображение' },
  resourceFont: { message: 'Шрифт' },
  resourceObject: { message: 'Объект' },
  resourceXmlhttprequest: { message: 'XHR/Fetch' },
  resourcePing: { message: 'Ping' },
  resourceCspReport: { message: 'CSP-отчёт' },
  resourceMedia: { message: 'Медиа' },
  resourceWebsocket: { message: 'WebSocket' },
  resourceOther: { message: 'Другое' },

  // Кнопки в подвале
  addHeader: { message: 'Заголовок' },
  addConditionButton: { message: 'Добавить условие' },
  feedback: { message: 'Обратная связь' },

  // Меню профилей
  profilesHeading: { message: 'Профили' },
  toggleProfile: { message: 'Переключить профиль $1' },
  runningClickToPause: { message: 'Работает — нажмите, чтобы поставить на паузу' },
  pausedClickToResume: { message: 'Пауза — нажмите, чтобы продолжить' },
  rename: { message: 'Переименовать' },
  renameProfile: { message: 'Переименовать профиль $1' },
  more: { message: 'Ещё' },
  actionsForProfile: { message: 'Действия с профилем $1' },
  duplicate: { message: 'Дублировать' },
  reorderHeadersAction: { message: 'Изменить порядок заголовков' },
  deleteProfileAction: { message: 'Удалить' },
  addProfile: { message: 'Добавить профиль' },
  profileMetaHeaders: { message: 'Заголовки: $1' },
  profileMetaFilters: { message: 'Фильтры: $1' },
  profileMetaAllRequests: { message: 'все запросы' },

  // Блок отображения
  displayPreferences: { message: 'Настройки отображения' },
  displayHeading: { message: 'Отображение' },
  showNotes: { message: 'Показывать заметки' },
  showNotesAcross: { message: 'Во всех профилях' },
  notesPrefFailed: { message: 'Не удалось сохранить настройку отображения. Попробуйте ещё раз.' },

  // Порядок заголовков
  headerMoved: { message: 'Заголовок перемещён на позицию $1 из $2.' },
  orderSaveFailed: { message: 'Не удалось сохранить порядок. Попробуйте ещё раз.' },


  // Диалог удаления профиля
  deleteDialogTitle: { message: 'Удалить «$1»?' },
  deleteDialogBody: { message: 'Заголовки и фильтры будут удалены. Отменить это нельзя.' },
  deleteDialogBodyActive: {
    message: 'Заголовки и фильтры будут удалены, профиль перестанет работать. Отменить это нельзя.'
  },
  cancel: { message: 'Отмена' },
  confirmDelete: { message: 'Удалить' },

  // Подписи иконки на панели браузера
  actionTitleActive: { message: 'HeaderKit — активно, заголовков: $1' },
  actionTitleReady: { message: 'HeaderKit — готов, добавьте заголовок' },

  // Ограничения набора
  setConditionLimit: { message: 'В наборе может быть не больше $1 условий' },

  // Валидация заголовков
  headerNameRequired: { message: 'Укажите имя заголовка' },
  headerNameInvalid: { message: 'Имя заголовка содержит недопустимые символы' },
  headerValueRequired: { message: 'Укажите значение заголовка' },
  headerValueControlChars: { message: 'Значение заголовка не может содержать управляющие символы' },
  headerValueTooLong: { message: 'Значение заголовка должно быть не длиннее 8192 символов' },

  // Валидация фильтров
  regexTooLong: { message: 'Регулярное выражение должно быть не длиннее $1 символов' },
  regexTooManyGroups: { message: 'В регулярном выражении допустимо не больше $1 групп' },
  regexTooDeep: { message: 'Глубина вложенности регулярного выражения — не больше $1 уровней' },
  regexBackreferences: { message: 'Обратные ссылки в регулярном выражении не поддерживаются' },
  regexLookaround: { message: 'Конструкции lookaround в регулярном выражении не поддерживаются' },
  regexNestedRepeat: { message: 'Регулярное выражение содержит повторяющуюся вложенную конструкцию' },
  regexAmbiguousAlternative: {
    message: 'Регулярное выражение содержит неоднозначную повторяющуюся альтернативу'
  },
  filterSpaces: { message: 'Пробелы не поддерживаются' },
  filterRemoveToApplyAll: { message: 'Уберите фильтр, чтобы применять ко всем запросам' },
  filterTooManyWildcards: { message: 'Допустимо не больше $1 символов *' },
  filterInvalidHttpUrl: { message: 'Введите корректный HTTP(S) URL' },
  filterInvalidHostOrUrl: { message: 'Введите хост или полный HTTP(S) URL' },
  filterExpressionTooLong: { message: 'Выражение фильтра должно быть не длиннее $1 символов' },
  regexOnlyIflag: { message: 'Поддерживается только флаг i' },
  regexAsciiOnly: { message: 'Регулярное выражение должно состоять из ASCII-символов' },
  regexInvalid: { message: 'Некорректное регулярное выражение' },
  filterInvalidExcludedDomain: { message: 'Некорректный домен в исключениях: «$1»' },

  // Типы разделов и операции
  tabHeaders: { message: 'Заголовки' },
  tabRedirects: { message: 'Редиректы' },
  tabCookies: { message: 'Cookie' },
  tabCsp: { message: 'CSP' },
  directionLabel: { message: 'Направление' },
  operationLabel: { message: 'Операция' },
  operationSet: { message: 'Задать' },
  operationAppend: { message: 'Дополнить' },
  operationRemove: { message: 'Удалить' },
  appendUnsupportedHeader: {
    message: 'Дополнить заголовок «$1» в запросе нельзя: Chrome разрешает append только для части заголовков'
  },
  importInvalidRedirect: { message: 'Некорректный редирект: $1' },
  importInvalidCookie: { message: 'Некорректная запись Cookie: $1' },
  importInvalidCsp: { message: 'Некорректная политика CSP: $1' },

  // Редиректы
  addRedirect: { message: 'Редирект' },
  deleteRedirect: { message: 'Удалить редирект' },
  toggleRedirect: { message: 'Включить или выключить редирект' },
  redirectTargetPlaceholder: { message: 'https://example.com/new' },
  redirectTargetLabel: { message: 'Целевой URL' },
  redirectConditionPlaceholder: { message: 'Условие: домен, URL, маска или регулярка' },
  redirectNote: { message: 'Заметка к редиректу' },
  redirectTargetRequired: { message: 'Укажите целевой URL редиректа' },
  redirectTargetInvalid: { message: 'Целевой URL должен быть корректным HTTP(S) URL' },
  redirectSubstitutionUnsupported: {
    message: 'Подстановка $1 поддерживается только для масок URL и регулярных выражений'
  },
  redirectNoCaptureGroups: { message: 'В условии нет групп захвата для подстановки' },
  redirectMissingGroup: { message: 'В целевом URL указана отсутствующая группа захвата $$$1' },
  redirectsEmpty: { message: 'Редиректов пока нет' },
  itemConstraintsToggle: { message: 'Дополнительные ограничения' },

  // Cookie
  addCookie: { message: 'Cookie' },
  deleteCookie: { message: 'Удалить запись Cookie' },
  toggleCookie: { message: 'Включить или выключить запись Cookie' },
  cookieNameLabel: { message: 'Имя Cookie' },
  cookieValueLabel: { message: 'Значение Cookie' },
  cookieDomainLabel: { message: 'Domain' },
  cookiePathLabel: { message: 'Path' },
  cookieExpiresLabel: { message: 'Expires' },
  cookieMaxAgeLabel: { message: 'Max-Age' },
  cookieSameSiteLabel: { message: 'SameSite' },
  cookieSecureLabel: { message: 'Secure' },
  cookieHttpOnlyLabel: { message: 'HttpOnly' },
  cookiePartitionedLabel: { message: 'Partitioned' },
  cookieSameSiteDefault: { message: 'Не указан' },
  cookieConditionPlaceholder: { message: 'Условие: домен, URL, маска или регулярка' },
  cookieNote: { message: 'Заметка к Cookie' },
  cookieRequestDirection: { message: 'Запрос (Cookie)' },
  cookieResponseDirection: { message: 'Ответ (Set-Cookie)' },
  cookieRemoveHint: {
    message: 'Удаление очищает весь заголовок Cookie или Set-Cookie на подходящих запросах, а не отдельную пару.'
  },
  cookieNameRequired: { message: 'Укажите имя Cookie' },
  cookieNameInvalid: { message: 'Имя Cookie содержит недопустимые символы' },
  cookieValueInvalid: { message: 'Значение Cookie содержит недопустимые символы' },
  cookieDomainInvalid: { message: 'Укажите корректный домен Cookie' },
  cookiePathInvalid: { message: 'Path должен начинаться с /' },
  cookieExpiresInvalid: { message: 'Укажите корректную дату или дату в формате ISO' },
  cookieMaxAgeInvalid: { message: 'Max-Age должен быть целым числом' },
  cookiePartitionedSecure: { message: 'Partitioned требует Secure' },
  cookiesEmpty: { message: 'Записей Cookie пока нет' },

  // CSP
  addCsp: { message: 'Политика CSP' },
  deleteCsp: { message: 'Удалить политику CSP' },
  toggleCsp: { message: 'Включить или выключить политику CSP' },
  cspModeLabel: { message: 'Режим' },
  cspModeEnforce: { message: 'Enforce' },
  cspModeReportOnly: { message: 'Report-Only' },
  cspConditionPlaceholder: { message: 'Условие: домен, URL, маска или регулярка' },
  cspExtraLabel: { message: 'Дополнительные директивы' },
  cspExtraPlaceholder: { message: 'upgrade-insecure-requests; report-uri /csp' },
  cspPreviewLabel: { message: 'Итоговая строка' },
  cspNote: { message: 'Заметка к CSP' },
  cspEmpty: { message: 'Укажите хотя бы одну директиву CSP' },
  cspControlChars: { message: 'Директивы CSP не могут содержать управляющие символы' },
  cspSemicolon: { message: 'Уберите точку с запятой из значения директивы: директивы разделяются автоматически' },
  cspDirectiveInvalid: { message: 'Некорректное имя директивы CSP: «$1»' },
  cspEmptyList: { message: 'Политик CSP пока нет' },

  // Тестер: дополнительные разделы
  testerRedirects: { message: 'Срабатывающие редиректы' },
  testerCookies: { message: 'Срабатывающие Cookie' },
  testerCsp: { message: 'Срабатывающие CSP' },
  testerRedirectLine: { message: '$1 → $2' }
};
