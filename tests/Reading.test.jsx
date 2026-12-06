// @vitest-environment jsdom

import { fireEvent, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Reading from '../src/screens/Reading.jsx'
import PassageList from '../src/screens/PassageList.jsx'
import { renderWithMantine } from './renderWithMantine.jsx'

const passage = {
  id: 'text-1',
  title: 'A short text',
  topic: 'Экология',
  paragraphs: ['Bees visit city gardens.'],
  words: [],
  questions: Array.from({ length: 5 }, (_, index) => ({
    id: 'q' + (index + 1),
    text: 'Question ' + (index + 1),
    options: ['First choice for question ' + (index + 1), 'Second choice', 'Third choice', 'Fourth choice'],
  })),
}

it('A2. Учитывает вариант A и разрешает проверку после подтверждения пятого ответа', () => {
  const onCheck = vi.fn()
  const confirmedAnswers = { q1: 1, q2: 2, q3: 3, q4: 1 }
  const props = { passage, vocab: [], onCheck }
  const draft = { answers: confirmedAnswers, checked: false }
  const { rerender } = renderWithMantine(
    <Reading {...props} draft={draft} />,
  )

  expect(screen.getByRole('button', { name: 'Проверить' }).disabled).toBe(true)

  rerender(
    <Reading
      {...props}
      draft={draft}
      pendingAnswer={{ question_id: 'q5', option: 0 }}
      disabled
    />,
  )

  const lastChoice = screen.getByRole('radio', { name: /First choice for question 5/ })
  expect(lastChoice.getAttribute('aria-checked')).toBe('true')
  expect(screen.getByText('Отвечено 4 из 5')).toBeTruthy()
  const pendingButton = screen.getByRole('button', { name: 'Проверить' })
  expect(pendingButton.disabled).toBe(true)
  fireEvent.click(pendingButton)
  expect(onCheck).not.toHaveBeenCalled()

  rerender(<Reading {...props} draft={{ answers: { ...confirmedAnswers, q5: 0 }, checked: false }} />)

  expect(screen.getByText('Отвечено 5 из 5')).toBeTruthy()
  const checkButton = screen.getByRole('button', { name: 'Проверить' })
  expect(checkButton.disabled).toBe(false)
  fireEvent.click(checkButton)
  expect(onCheck).toHaveBeenCalledTimes(1)
})

it.each([
  { shown: 'Well-known', key: 'well-known', translation: 'известный' },
  { shown: 'Bee’s', key: 'bee’s', translation: 'пчелиный' },
])('L16. Открывает целое слово $shown и находит перевод без учёта регистра', ({ shown, key, translation }) => {
  const example = shown + ' appears in a sentence.'
  const text = { ...passage, paragraphs: [example], words: [{ word: key, translation, example }] }
  renderWithMantine(<Reading passage={text} vocab={[]} draft={{ answers: {}, checked: false }} />)
  fireEvent.click(screen.getByText(shown, { exact: true }))

  expect(screen.getByRole('dialog').closest('p')).toBeNull()
  expect(screen.getByText(key, { exact: true })).toBeTruthy()
  expect(screen.getByText(translation)).toBeTruthy()
})

it('L16. Добавляет пометку «перенесённый» только для исторического результата', () => {
  const { rerender } = renderWithMantine(
    <PassageList passages={[passage]} results={{ [passage.id]: { best: 4, total: 5, imported: true } }} />,
  )
  expect(screen.getByText('Пройден, лучший результат 4/5 (перенесённый)')).toBeTruthy()
  rerender(<PassageList passages={[passage]} results={{ [passage.id]: { best: 5, total: 5, imported: false } }} />)

  expect(screen.getByText('Пройден, лучший результат 5/5')).toBeTruthy()
  expect(screen.queryByText(/перенесённый/)).toBeNull()
})
