# IELTS Reading Trainer

Тренажёр для подготовки к IELTS Reading. Войдите в аккаунт, выберите один из трёх текстов, ответьте на вопросы и проверьте результат. Незнакомые слова можно сохранять в личный словарь и повторять по карточкам. Ответы, словарь и прогресс сохраняются в Supabase.

[Открыть тренажёр](https://ulianapucha.github.io/IELTSTrainer/) · [Успешный запуск GitHub Actions](https://github.com/UlianaPucha/IELTSTrainer/actions/runs/48288895232)

## Локальный запуск

1. Установите Node.js 26 и выполните `npm ci` в корне репозитория.
2. Скопируйте [`.env.example`](.env.example) в `.env.local`. Заполните `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY` публичными значениями из окна **Connect** в Supabase.
3. Если используете новый проект Supabase, выполните SQL-файлы из [`supabase/drafts/`](supabase/drafts/) в порядке `01`, `02`, `03`. В **Authentication → URL Configuration → Redirect URLs** добавьте `http://127.0.0.1:5173/` для подтверждения регистрации и восстановления пароля.
4. Запустите сервер и откройте [127.0.0.1:5173](http://127.0.0.1:5173/).

   ```sh
   npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
   ```

Команда `npm run build` собирает приложение в `dist/`.

## Тесты

```sh
npm test
```

Локальные тесты используют фикстуры и временные базы. Доступ к облачному Supabase для них не требуется.

Чтобы запустить smoke-тест на опубликованном сайте, перенесите `SMOKE_TEST_EMAIL` и `SMOKE_TEST_PASSWORD` из `.env.example` в локальный `.env.smoke.local` без `#` и заполните данными подтверждённого тестового аккаунта. Затем выполните команды ниже. [Подробнее о smoke-тесте](plans/12-testing.md#локальный-запуск-smoke-теста)

```sh
npx playwright install chromium --only-shell
npm run test:smoke
```
