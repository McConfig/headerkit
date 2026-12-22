# Как помочь проекту

HeaderKit решает одну задачу: менять HTTP-заголовки без лишних кнопок. Если хочешь добавить функцию, сначала открой issue и опиши, зачем она нужна. Так мы не потратим время на код, который не попадёт в релиз.

## Подготовка

Клонируй репозиторий и поставь зависимости:

```bash
git clone https://github.com/McConfig/headerkit.git
cd headerkit
npm ci
```

Проверь, что сборка работает:

```bash
npm run build
```

В корне появится `dist` с манифестом и бандлами.

## Команды

```bash
npm run dev        # dev-сборка с наблюдением
npm run build      # разовая dev-сборка
npm run build:prod # production-сборка
npm run zip        # production-сборка и архив
npm run lint       # ESLint
npm test           # Jest
```

## Проверить расширение руками

1. Открой `chrome://extensions/`.
2. Включи **Developer mode**.
3. Нажми **Load unpacked** и выбери `dist`.
4. После пересборки обнови карточку расширения.

## Перед pull request

Прогони линтер и тесты:

```bash
npm run lint
npm test
```

Если трогал background, попап или правила `declarativeNetRequest`, добавь e2e:

```bash
npx playwright install chromium
npm run test:e2e
```

## Что мы ждём от кода

- Один PR решает одну задачу. Рефакторинг и новая функция едут отдельно.
- Стиль как вокруг: обычный JavaScript, без фреймворков. Новую зависимость добавляй только с обоснованием.
- Данные из импортированного JSON-файла и из полей ввода считаются недоверенными. Никакого `innerHTML` с ними, только `textContent` или сборка DOM через `createElement`. Импорт обязан пройти `parseSetFile` и `ValidationUtils` до записи в хранилище.
- Меняешь разрешения в манифесте, объясни зачем. Мы стараемся держать их минимальными.
- Строки интерфейса идут через `t()` и `src/core/messages.ru.js`, затем `npm run i18n:gen`.
- Заголовок коммита говорит, что изменилось. Тело объясняет почему.

## Pull request

1. Создай ветку `feature/...` или `fix/...`.
2. Закоммить изменение.
3. Открой PR: что поменял и зачем.
4. Дождись зелёного `Quality` (линт, Jest, Chromium e2e).
5. После ревью мерж в `main`.

Уязвимости не обсуждаем в публичных issue. Порядок описан в [SECURITY.md](SECURITY.md).
