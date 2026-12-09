import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const [passage] = JSON.parse(readFileSync(new URL('../src/data/passages.json', import.meta.url), 'utf8'))
const questions = passage.questions
const total = questions.length
const expectedScore = total - 1
const letters = 'ABCD'
const answers = questions.map((question, index) =>
  index === 0 ? (question.answer + 1) % question.options.length : question.answer,
)
const words = [
  { ...passage.words.find(({ word }) => word === 'remarkably'), expectedStatus: '✓ выучено' },
  { word: 'beekeeping', translation: 'пчеловодство', expectedStatus: '● учу' },
]

test('Вход, чтение, словарь и карточки с сохранением прогресса', async ({ page, baseURL }) => {
  const pagesHost = new URL(baseURL).hostname
  const heading = (name) => page.getByRole('heading', { name, exact: true })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const exactText = (value) => page.getByText(value, { exact: true })
  const passageCard = page.getByRole('listitem').filter({ has: heading(passage.title) })
  const readingTitle = page.getByRole('heading', { name: passage.title, exact: true, level: 2 })
  const review = button('Пройти ещё раз')
  const check = button('Проверить')
  const wordRow = (word) => page.getByRole('listitem').filter({ has: button(`Удалить ${word}`) })
  const answer = (index) => {
    const option = answers[index]
    const question = questions[index]
    return page.locator('.question').filter({ hasText: question.text })
      .getByRole('radio', { name: `${letters[option]} ${question.options[option]}`, exact: true })
  }

  const browserErrors = new Set()
  function service(url) {
    const { hostname } = new URL(url)
    if (hostname === pagesHost) return 'GitHub Pages'
    if (hostname.endsWith('.supabase.co')) return 'Supabase'
  }
  page.on('pageerror', () => browserErrors.add('Необработанное исключение JavaScript'))
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.add('Ошибка в консоли браузера')
  })
  page.on('response', (response) => {
    const source = service(response.url())
    if (source && response.status() >= 400) browserErrors.add(`HTTP ${response.status()} (${source})`)
  })
  page.on('requestfailed', (request) => {
    const source = service(request.url())
    if (source && request.failure()?.errorText !== 'net::ERR_ABORTED') {
      browserErrors.add(`Сетевой сбой (${source})`)
    }
  })

  async function step(name, run) {
    await test.step(name, async () => {
      await run()
      expect(await page.getByRole('alert').count(), 'Сообщения об ошибках в интерфейсе').toBe(0)
      expect([...browserErrors], 'Ошибки браузера и ответы сервера').toEqual([])
    })
  }

  async function expectNoOverflow() {
    await expect.poll(() => page.evaluate(() =>
      document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ), { message: 'Страница помещается по ширине' }).toBe(true)
  }

  async function expectReview() {
    await expect(readingTitle).toBeVisible()
    await expect(exactText(`Правильно ${expectedScore} из ${total}`)).toBeVisible()
    const firstQuestion = page.locator('.question').filter({ hasText: questions[0].text })
    await expect(firstQuestion.getByText(`Правильный ответ: ${letters[questions[0].answer]}`, { exact: true }))
      .toBeVisible()
    await expect(answer(0)).toBeChecked()
    await expect(answer(0)).toBeDisabled()
  }

  await step('Открыть опубликованный сайт', async () => {
    const response = await page.goto(baseURL)
    expect(response?.ok(), 'GitHub Pages вернул успешный ответ').toBe(true)
    await expect(page).toHaveURL(baseURL)
    await expect(heading('Вход')).toBeVisible()
  })

  await step('Войти отдельным тестовым аккаунтом', async () => {
    const { SMOKE_TEST_EMAIL: email, SMOKE_TEST_PASSWORD: password } = process.env
    if (!email?.trim() || !password) {
      throw new Error('Задайте SMOKE_TEST_EMAIL и SMOKE_TEST_PASSWORD для отдельного тестового аккаунта.')
    }
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Пароль', { exact: true })).toBeVisible()
    try {
      // Playwright включает значение locator.fill в отчёт. Передаём данные полям без имён шагов с их значениями.
      await page.evaluate(([login, secret]) => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        for (const [type, value] of [['email', login], ['password', secret]]) {
          const field = document.querySelector(`form input[type="${type}"]`)
          setValue.call(field, value)
          field.dispatchEvent(new Event('input', { bubbles: true }))
        }
      }, [email, password])
    } catch {
      throw new Error('Не удалось заполнить форму входа тестового аккаунта.')
    }
    await button('Войти').click()
    await expect(button('Тексты').or(page.getByRole('alert'))).toBeVisible()
    expect(await page.getByRole('alert').count(), 'Supabase принял данные тестового аккаунта').toBe(0)
    await expect(button('Тексты')).toBeEnabled()
  })

  let bestBefore = 0
  let existingLearningWords = []
  await step('Проверить исходное состояние словаря и открыть первый текст', async () => {
    await button('Словарь').click()
    await expect(heading('Словарь')).toBeVisible()
    for (const { word } of words) {
      await expect(wordRow(word), `В начале прогона слово ${word} свободно для теста`).toHaveCount(0)
    }
    existingLearningWords = await page.getByRole('listitem').filter({ has: exactText('● учу') })
      .locator('strong').allTextContents()
    await expectNoOverflow()

    await button('Тексты').click()
    await expect(heading('Тексты')).toBeVisible()
    await expect(button('Читать')).toHaveCount(3)
    await expectNoOverflow()
    const result = await passageCard.getByText(/^(Не пройден|Пройден, лучший результат )/).textContent()
    bestBefore = Number(result.match(/лучший результат (\d+)\//)?.[1] ?? 0)
    await passageCard.getByRole('button', { name: 'Читать', exact: true }).click()
    await expect(readingTitle).toBeVisible()
    await expectNoOverflow()
    if (await review.isVisible()) await review.click()
    await expect(check).toBeVisible()
  })

  await step('Сохранить два ответа и восстановить их после перезагрузки', async () => {
    for (const index of [0, 1]) {
      await answer(index).click()
      await expect(answer(index)).toBeEnabled()
    }
    await page.reload()
    await expect(readingTitle).toBeVisible()
    await expect(answer(0)).toBeChecked()
    await expect(answer(1)).toBeChecked()
  })

  await step('Завершить текст и проверить счёт, разбор и рекорд', async () => {
    for (let index = 2; index < total; index++) await answer(index).click()
    await expect(exactText(`Отвечено ${total} из ${total}`)).toBeVisible()
    await check.click()
    await expectReview()
    await page.reload()
    await expectReview()
    await page.setViewportSize({ width: 375, height: 812 })
    await expectNoOverflow()
    await button('← К текстам').click()
    await expect(passageCard.getByText(`Пройден, лучший результат ${Math.max(bestBefore, expectedScore)}/${total}`,
      { exact: true })).toBeVisible()
    await expectNoOverflow()
    await passageCard.getByRole('button', { name: 'Читать', exact: true }).click()
    await expectReview()
  })

  await step('Добавить два слова и проверить словарь после перезагрузки', async () => {
    const popup = page.locator('.word-popover')
    for (const [index, { word, translation }] of words.entries()) {
      await page.locator('.passage-body .word').filter({ hasText: new RegExp(`^${word}$`, 'i') }).first().click()
      await expect(popup.getByText(word, { exact: true })).toBeVisible()
      if (index === 0) {
        await expect(popup.getByText(translation, { exact: true })).toBeVisible()
      } else {
        await popup.getByRole('textbox', { name: 'Ваш перевод' }).fill(translation)
      }
      await popup.getByRole('button', { name: 'В словарь', exact: true }).click()
      await expect(popup.getByText('✓ В словаре · учу', { exact: true })).toBeVisible()
      await popup.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await expect(popup).toBeHidden()
    }
    await button('В словарь').click()
    await expect(heading('Словарь')).toBeVisible()
    await page.reload()
    await expect(heading('Словарь')).toBeVisible()
    for (const { word, translation } of words) {
      await expect(wordRow(word)).toHaveCount(1)
      await expect(wordRow(word).getByText(translation, { exact: true })).toBeVisible()
      await expect(wordRow(word).getByText('● учу', { exact: true })).toBeVisible()
    }
    await expectNoOverflow()
  })

  await step('Повторить карточки и проверить сохранение очереди, итога и статусов', async () => {
    await button('Повторить').click()
    const card = page.locator('.flashcard')
    const front = card.locator('.front .flash-word')
    const cardTotal = existingLearningWords.length + words.length
    await expect(exactText(`1 / ${cardTotal}`)).toBeVisible()
    // Уже сохранённые слова идут первыми. «Не знаю» оставляет их в исходном статусе «учу».
    for (let index = 0; index < existingLearningWords.length; index++) {
      expect(existingLearningWords.includes(await front.textContent()), 'В очереди прежнее слово со статусом «учу»')
        .toBe(true)
      await button('Не знаю').click()
      await expect(exactText(`${index + 2} / ${cardTotal}`)).toBeVisible()
    }
    await expect(front).toHaveText(words[0].word)
    await page.setViewportSize({ width: 1100, height: 900 })
    await expectNoOverflow()
    await page.setViewportSize({ width: 375, height: 812 })
    await card.click()
    await expect(card.locator('.flipped .back .flash-word')).toHaveText(words[0].translation)
    await expectNoOverflow()
    await button('Знаю').click()
    await expect(exactText(`${cardTotal} / ${cardTotal}`)).toBeVisible()
    await page.reload()
    await expect(exactText(`${cardTotal} / ${cardTotal}`)).toBeVisible()
    await expect(front).toHaveText(words[1].word)
    await button('Не знаю').click()
    await expect(heading('Сессия завершена')).toBeVisible()
    await page.reload()
    await expect(heading('Сессия завершена')).toBeVisible()
    await expect(exactText(`1 из ${cardTotal}`)).toBeVisible()
    await expect(page.getByRole('img', { name: `Знаю 1, не знаю ${cardTotal - 1}` })).toBeVisible()
    await button('В словарь').click()
    await expect(heading('Словарь')).toBeVisible()
    await page.reload()
    for (const { word, expectedStatus } of words) {
      await expect(wordRow(word).getByText(expectedStatus, { exact: true })).toBeVisible()
    }
    for (const word of existingLearningWords) {
      expect(await wordRow(word).getByText('● учу', { exact: true }).count(), 'Прежний статус слова сохранился')
        .toBe(1)
    }
  })

  await step('Удалить два добавленных тестовых слова и выйти', async () => {
    for (const { word } of words) {
      await button(`Удалить ${word}`).click()
      await expect(wordRow(word)).toHaveCount(0)
    }
    await button('Выйти').click()
    await expect(heading('Вход')).toBeVisible()
  })
})
