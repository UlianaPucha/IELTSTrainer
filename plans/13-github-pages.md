# План 13 — Проверки и выпуск на GitHub Pages

**Статус.** Проверки, выпуск GitHub Pages и smoke-тест прошли в [запуске GitHub Actions №4](https://github.com/UlianaPucha/IELTSTrainer/actions/runs/48288895232) для коммита `e93fede`.

**Основание.** Публичный репозиторий `UlianaPucha/IELTSTrainer`, настройки Pages с источником GitHub Actions и 87 локальных тестов плана 12. Публикуемый адрес — `https://ulianapucha.github.io/IELTSTrainer/`. В запросе для выпуска указана ветка `main`. На момент работы локальная ветка по умолчанию и ранее настроенное окружение используют `master`.

## Шаги

1. Выполнено. В workflow запускаются `npm ci`, `npm test` и сборку для pull request в `main` и push в `main`. Проверки работают без доступа к окружению публикации.
2. Выполнено в workflow. После успешных проверок на push Vite собирает сайт с базовым путём `/IELTSTrainer/`. Сборка получает публичные параметры Supabase из окружения `github-pages`. В Pages публикуется `dist`.
3. Выполнено. Ветка по умолчанию и локальная ветка переименованы в `main`. Окружение `github-pages` разрешает выпуск из `main`. Источник Pages — GitHub Actions. В окружении используются `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY` из Environment secrets.
4. Локально пройдены проверка YAML, 87 тестов и два варианта сборки с файлами под `/IELTSTrainer/assets/`. Для теста параллельной записи включено восстановление ссылок на файлы embedded-postgres на runner. Выпуск публичного сайта подтверждён в [запуске №3](https://github.com/UlianaPucha/IELTSTrainer/actions/runs/48164245446).
5. Выполнено. `smoke` запустился после успешного `deploy` и прошёл в GitHub Actions №4. URL выпуска и секреты передаются в шаг Playwright. Настройка описана в [плане 12](12-testing.md#запуск-в-github-actions).

## Где смотреть результат

- Pull request → **Checks** → **Проверки**. Шаги показывают установку зависимостей, тесты и проверочную сборку.
- Репозиторий → **Actions** → **Проверки и выпуск на GitHub Pages** → запуск нужного коммита. Последовательность задач для push в `main` — **Проверки → Публикация → Smoke-тест**. Адрес опубликованного сайта отображается в окружении `github-pages`.

## Результат первого запуска

- В [запуске №1](https://github.com/UlianaPucha/IELTSTrainer/actions/runs/47701023243) задача «Проверки» прошла. В первой попытке Pages создал деплой и сообщил `Deployment failed, try again later`. Более подробная причина в журнале отсутствует.
- Вторая попытка нашла два артефакта `github-pages` в одном запуске. Загрузка и деплой теперь используют одно имя с номером попытки `github.run_attempt`, чтобы выбирать только артефакт текущей попытки. После исправления [запуск №2](https://github.com/UlianaPucha/IELTSTrainer/actions/runs/48094405355) прошёл.

## Границы

Коммит и push выполняет пользователь. Проверки Supabase Auth и ручной прогон опубликованного сайта описаны в планах 10 и 12.
